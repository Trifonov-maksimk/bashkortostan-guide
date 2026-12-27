"""Moderated changes to public content. Reporters are never exposed to authors."""
from datetime import datetime, timezone
from hashlib import sha256
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, HttpUrl, ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import notices
from app.database import get_db
from app.models import Attraction, CommunitySubmission, Feedback, Story, TravelProfile, Visit

Kind = Literal["correction", "story", "review"]
FIELDS = {"address": 300, "opening_hours": 200, "phone": 200, "ticket_price": 100, "website_url": 1000,
          "parking_info": 500, "public_transport": 500, "access_info": 3000, "description": 5000, "coordinates": 60}


class Request(BaseModel, extra="forbid", str_strip_whitespace=True):
    kind: Kind
    target: int = Field(gt=0, le=2147483647, strict=True)
    reason: str = Field(min_length=3, max_length=1000)
    field: str = Field(default="", max_length=32)
    proposed: str = Field(default="", max_length=5000)


class Decision(BaseModel, extra="forbid", str_strip_whitespace=True):
    status: Literal["approved", "rejected", "restored"]
    note: str = Field(default="", max_length=500)


def changes(field, value):
    if field not in FIELDS or not value or len(value) > FIELDS[field]:
        raise HTTPException(422, "Проверьте поле и длину предложенного значения.")
    if field == "coordinates":
        try:
            lat, lon = map(float, value.split(","))
            if 51.5 <= lat <= 56.6 and 53 <= lon <= 60.01:
                return {"latitude": lat, "longitude": lon}
        except ValueError:
            pass
        raise HTTPException(422, "Укажите широту и долготу в Башкортостане через запятую.")
    if field == "website_url":
        try:
            url = HttpUrl(value)
            if not url.username and not url.password and value.lower().startswith(("https://", "http://")):
                return {field: value}
        except ValidationError:
            pass
        raise HTTPException(422, "Укажите полный адрес сайта без логина и пароля.")
    return {field: value}


def content(db, kind, key, field, lock=False, hidden=False):
    # A withdrawn story or private profile must disappear from the review queue.
    if kind == "story":
        stmt = (select(Story, Visit.user_id, Attraction).join(Visit, Visit.id == Story.visit_id)
                .join(TravelProfile, TravelProfile.user_id == Visit.user_id)
                .join(Attraction, Attraction.id == Visit.attraction_id)
                .where(Story.id == key, TravelProfile.public.is_(True), Story.hidden.is_(hidden)))
        row = db.execute(stmt.with_for_update(of=Story) if lock else stmt).first()
        if not row or not row[2].is_active:
            return None
        obj, author, place = row
        value, photos = obj.body, []
    elif kind == "review":
        obj = db.get(CommunitySubmission, key, with_for_update=lock)
        if not obj or obj.kind != "comment" or obj.status != "approved" or not obj.attraction or not obj.attraction.is_active:
            return None
        place, author, value, photos = obj.attraction, obj.user_id, obj.content, obj.photos or []
    else:
        obj = db.get(Attraction, key, with_for_update=lock)
        if not obj or not obj.is_active:
            return None
        place, author, photos = obj, None, []
        value = (f"{obj.latitude}, {obj.longitude}" if obj.latitude is not None else "") if field == "coordinates" else getattr(obj, field) or ""
    signature = sha256(repr((value, photos, getattr(obj, "rating", None))).encode()).hexdigest()
    return obj, author, dict(place=place.name, slug=place.slug, value=value, photos=photos), signature


def view(db, row, admin=False):
    result = dict(id=row.id, kind=row.kind, status=row.status, created_at=row.created_at, place=row.baseline["place"],
                  field=row.field, reason=row.reason, proposed=row.proposed, note=row.note, resolved_at=row.resolved_at)
    if admin:
        target = content(db, row.kind, row.target, row.field, hidden=row.kind == "story" and row.status == "approved")
        result.update(current=target[2] if target else None,
                      stale=not target or target[3] != row.baseline["signature"])
    return result


def router(authenticate, require_admin, check_origin):
    api = APIRouter(tags=["Обращения"], dependencies=[Depends(check_origin), Depends(notices.private)])

    @api.post("/feedback", status_code=201)
    def submit(data: Request, user=Depends(authenticate), db: Session = Depends(get_db)):
        if data.kind == "correction":
            changes(data.field, data.proposed)
        elif data.field or data.proposed:
            raise HTTPException(422, "Для жалобы укажите только причину.")
        target = content(db, data.kind, data.target, data.field, lock=True)
        if not target:
            raise HTTPException(404, "Материал недоступен.")
        _, author, details, signature = target
        if author == user["id"]:
            raise HTTPException(422, "Свой материал можно изменить или удалить в личном кабинете.")
        if data.kind == "correction" and details["value"] == data.proposed:
            raise HTTPException(422, "Такое значение уже указано.")
        row = Feedback(user_id=user["id"], baseline=dict(signature=signature, place=details["place"]), **data.model_dump())
        db.add(row)
        try:
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            raise HTTPException(409, "Ваше обращение по этому вопросу уже проверяется.") from exc
        return view(db, row)

    @api.get("/feedback")
    def mine(user=Depends(authenticate), db: Session = Depends(get_db)):
        return [view(db, row) for row in db.scalars(select(Feedback).filter_by(user_id=user["id"])
                                                    .order_by(Feedback.id.desc()))]

    @api.get("/admin/feedback")
    def queue(status: Literal["pending", "approved", "rejected", "restored"] = "pending", kind: Kind | None = None,
              before: int | None = Query(None, gt=0), admin=Depends(require_admin), db: Session = Depends(get_db)):
        stmt = select(Feedback).filter_by(status=status)
        if kind:
            stmt = stmt.where(Feedback.kind == kind)
        if before:
            stmt = stmt.where(Feedback.id < before)
        rows = db.scalars(stmt.order_by(Feedback.id.desc()).limit(21)).all()
        return dict(items=[view(db, row, True) for row in rows[:20]], more=len(rows) > 20)

    @api.patch("/admin/feedback/{key}", status_code=204)
    def resolve(key: int, data: Decision, admin=Depends(require_admin), db: Session = Depends(get_db)):
        row = db.get(Feedback, key, with_for_update=True)
        if not row:
            raise HTTPException(404, "Обращение не найдено.")
        restoring = data.status == "restored"
        if (restoring and (row.kind != "story" or row.status != "approved")) or (not restoring and row.status != "pending"):
            raise HTTPException(409, "Решение уже принято. Обновите очередь.")
        now = datetime.now(timezone.utc)
        if data.status != "rejected":
            target = content(db, row.kind, row.target, row.field, lock=True, hidden=restoring)
            if not target or target[3] != row.baseline["signature"]:
                raise HTTPException(409, "Материал изменён или недоступен. Обновите очередь.")
            obj, owner, _, _ = target
            if row.kind == "correction":
                for field, value in changes(row.field, row.proposed).items():
                    setattr(obj, field, value)
            elif row.kind == "story":
                obj.hidden = not restoring
                message = "Модератор восстановил ваш рассказ." if restoring else "Модератор скрыл ваш рассказ."
                notices.send(db, owner, "moderation", message, "/community?tab=me")
            else:
                obj.status, obj.moderated_at, obj.moderated_by_user_id = "rejected", now, admin["id"]
                obj.admin_note = "Скрыто по результатам проверки."
                notices.send(db, owner, "moderation", "Модератор скрыл ваш отзыв.", "/account#profile")
        row.status, row.note, row.resolved_at, row.moderator = data.status, data.note, now, admin["id"]
        outcome = {"approved": "принято", "rejected": "отклонено", "restored": "пересмотрено"}[data.status]
        notices.send(db, row.user_id, "moderation", f"Ваше обращение №{row.id} {outcome}.", "/notifications?tab=mine")
        db.commit()

    return api
