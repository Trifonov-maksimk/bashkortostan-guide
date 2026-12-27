"""In-app events written in the transaction that caused them."""
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, StrictBool
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import JourneyAccess, Notice, NoticeSettings, Subscription


class Settings(BaseModel, extra="forbid"):
    follows: StrictBool = True
    stories: StrictBool = True
    journeys: StrictBool = True
    moderation: StrictBool = True


def send(db, uid, category, message, link):
    settings = db.get(NoticeSettings, uid)
    if not settings or getattr(settings, category):
        db.add(Notice(user_id=uid, category=category, message=message, link=link))


def published(db, uid):
    followers = select(Subscription.follower_id).outerjoin(
        NoticeSettings, NoticeSettings.user_id == Subscription.follower_id
    ).where(Subscription.author_id == uid, NoticeSettings.stories.is_not(False))
    for follower in db.scalars(followers):
        db.add(Notice(user_id=follower, category="stories", message="В ваших подписках появился новый рассказ.",
                      link="/community?tab=feed"))


def journey(db, item, actor, removed=False):
    recipients = set(db.scalars(select(JourneyAccess.user_id).where(
        JourneyAccess.journey_id == item.id, JourneyAccess.user_id.is_not(None))))
    recipients.add(item.user_id)
    for uid in recipients - {actor}:
        send(db, uid, "journeys", "Владелец удалил совместное путешествие." if removed else
             "Обновлена программа «" + item.plan["name"] + "».", "/journeys" if removed else f"/journeys/{item.id}")


def private(response: Response):
    response.headers["Cache-Control"] = "private, no-store"


def count(db, uid):
    return db.scalar(select(func.count()).select_from(Notice).filter_by(user_id=uid, seen=False))


def router(authenticate, check_origin):
    api = APIRouter(prefix="/notifications", tags=["Уведомления"],
                    dependencies=[Depends(check_origin), Depends(private)])

    @api.get("/count")
    def unread(user=Depends(authenticate), db: Session = Depends(get_db)):
        return {"unread": count(db, user["id"])}

    @api.get("")
    def inbox(before: int | None = Query(None, gt=0), unread: bool = False,
              user=Depends(authenticate), db: Session = Depends(get_db)):
        uid = user["id"]
        stmt = select(Notice).filter_by(user_id=uid)
        if before:
            stmt = stmt.where(Notice.id < before)
        if unread:
            stmt = stmt.where(Notice.seen.is_(False))
        items = db.scalars(stmt.order_by(Notice.id.desc()).limit(21)).all()
        settings = db.get(NoticeSettings, uid)
        return dict(unread=count(db, uid), more=len(items) > 20, admin=user["is_admin"],
                    settings=Settings.model_validate(settings, from_attributes=True) if settings else Settings(),
                    items=[dict(id=n.id, category=n.category, link=n.link, message=n.message,
                                seen=n.seen, created_at=n.created_at) for n in items[:20]])

    @api.patch("/settings", status_code=204)
    def configure(data: Settings, user=Depends(authenticate), db: Session = Depends(get_db)):
        uid = user["id"]
        row = db.get(NoticeSettings, uid, with_for_update=True) or NoticeSettings(user_id=uid)
        for key, value in data.model_dump(exclude_unset=True).items():
            setattr(row, key, value)
        for key in Settings.model_fields:
            if getattr(row, key) is None:
                setattr(row, key, True)
        db.add(row)
        db.commit()

    @api.patch("/read", status_code=204)
    def read_all(through: int = Query(gt=0), user=Depends(authenticate), db: Session = Depends(get_db)):
        db.execute(update(Notice).where(Notice.user_id == user["id"], Notice.id <= through,
                                        Notice.seen.is_(False)).values(seen=True))
        db.commit()

    @api.patch("/{key}/read", status_code=204)
    def read(key: int, user=Depends(authenticate), db: Session = Depends(get_db)):
        row = db.scalar(select(Notice).filter_by(user_id=user["id"], id=key))
        if not row:
            raise HTTPException(404, "Уведомление не найдено.")
        row.seen = True
        db.commit()

    return api
