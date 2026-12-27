"""Single-use invitations. The journey row serializes membership and plan changes."""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import secrets
from typing import Literal

from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app import notices
from app.models import Journey, JourneyAccess


class Grant(BaseModel, extra="forbid"):
    role: Literal["viewer", "editor"]


class Join(BaseModel, extra="forbid", str_strip_whitespace=True):
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    alias: str = Field(min_length=2, max_length=60)


def access(db, uid, key, *, lock=False):
    item = db.get(Journey, key, with_for_update=lock)
    if item:
        if item.user_id == uid:
            return item, "owner"
        role = db.scalar(select(JourneyAccess.role).filter_by(journey_id=key, user_id=uid))
        if role:
            return item, role
    raise HTTPException(404, "Путешествие не найдено или доступ закрыт.")


def digest(token):
    return sha256(token.encode("ascii")).hexdigest()


def install(api, authenticate, owned):
    @api.get("/{key}/members")
    def members(key: int, user=Depends(authenticate), db: Session = Depends(get_db)):
        owned(db, user["id"], key)
        rows = db.scalars(select(JourneyAccess).filter_by(journey_id=key).where(or_(
            JourneyAccess.user_id.is_not(None), JourneyAccess.expires > datetime.now(timezone.utc)
        )).order_by(JourneyAccess.id.desc()))
        return [dict(id=m.id, alias=m.alias, role=m.role, expires=m.expires if not m.user_id else None)
                for m in rows]

    @api.post("/{key}/members", status_code=201)
    def invite(key: int, data: Grant, user=Depends(authenticate), db: Session = Depends(get_db)):
        owned(db, user["id"], key, lock=True)
        token = secrets.token_urlsafe(32)
        member = JourneyAccess(journey_id=key, role=data.role, token_hash=digest(token),
                               expires=datetime.now(timezone.utc) + timedelta(days=7))
        db.add(member)
        db.flush()
        result = dict(id=member.id, token=token, expires=member.expires)
        db.commit()
        return result

    @api.post("/access/join")
    def join(data: Join, user=Depends(authenticate), db: Session = Depends(get_db)):
        uid = user["id"]
        value = digest(data.token)
        key = db.scalar(select(JourneyAccess.journey_id).filter_by(token_hash=value))
        invalid = HTTPException(404, "Приглашение использовано, отозвано или истекло.")
        if key is None:
            raise invalid
        item = db.get(Journey, key, with_for_update=True)
        invite = db.scalar(select(JourneyAccess).filter_by(journey_id=key, token_hash=value)
                           .where(JourneyAccess.expires > datetime.now(timezone.utc)))
        if not item or not invite:
            raise invalid
        if item.user_id == uid or db.scalar(select(JourneyAccess.id).filter_by(journey_id=key, user_id=uid)):
            raise HTTPException(409, "У вас уже есть доступ к этому путешествию.")
        invite.user_id, invite.alias, invite.token_hash = uid, data.alias, None
        notices.send(db, item.user_id, "journeys", data.alias + " принимает приглашение в поездку «" +
                     item.plan.get("name", "") + "».", f"/journeys/{key}")
        notices.send(db, uid, "journeys", "Вы присоединились к совместной поездке.", f"/journeys/{key}")
        db.commit()
        return dict(id=key, role=invite.role)

    def get_grant(db, uid, key, grant_id):
        owned(db, uid, key, lock=True)
        grant = db.scalar(select(JourneyAccess).filter_by(journey_id=key, id=grant_id))
        if not grant:
            raise HTTPException(404, "Участник или приглашение не найдены.")
        return grant

    @api.patch("/{key}/members/{grant_id}", status_code=204)
    def update_role(key: int, grant_id: int, data: Grant, user=Depends(authenticate), db: Session = Depends(get_db)):
        grant = get_grant(db, user["id"], key, grant_id)
        if not grant.user_id:
            raise HTTPException(422, "Отзовите приглашение и создайте новое с нужными правами.")
        if grant.role != data.role:
            text = "Теперь вы можете редактировать поездку." if data.role == "editor" else "Поездка доступна только для просмотра."
            notices.send(db, grant.user_id, "journeys", text, f"/journeys/{key}")
            grant.role = data.role
        db.commit()

    @api.delete("/{key}/members/{grant_id}", status_code=204)
    def revoke(key: int, grant_id: int, user=Depends(authenticate), db: Session = Depends(get_db)):
        grant = get_grant(db, user["id"], key, grant_id)
        if grant.user_id:
            notices.send(db, grant.user_id, "journeys", "Владелец закрыл вам доступ к поездке.", "/journeys")
        db.delete(grant)
        db.commit()

    @api.delete("/{key}/membership", status_code=204)
    def leave(key: int, user=Depends(authenticate), db: Session = Depends(get_db)):
        uid = user["id"]
        item, role = access(db, uid, key, lock=True)
        if role == "owner":
            raise HTTPException(422, "Владелец не может покинуть своё путешествие.")
        db.delete(db.scalar(select(JourneyAccess).filter_by(journey_id=key, user_id=uid)))
        notices.send(db, item.user_id, "journeys", "Участник покинул совместную поездку.", f"/journeys/{key}")
        db.commit()
