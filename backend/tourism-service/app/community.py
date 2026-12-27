"""Community content is explicitly authored. Never serialize a diary entry or login profile."""
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field, StrictBool
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app import notices
from app.models import Attraction, Story, Subscription, TravelProfile, Visit
from app.traveler import PRIVATE, active_place, owned_visit


class ProfileInput(BaseModel, extra="forbid", str_strip_whitespace=True):
    name: str = Field(min_length=2, max_length=60)
    about: str = Field(default="", max_length=500)
    public: StrictBool


class StoryInput(BaseModel, extra="forbid", str_strip_whitespace=True):
    body: str = Field(min_length=2, max_length=2000)


def author(profile):
    return dict(slug=profile.slug, name=profile.name, about=profile.about)


def public_profile(db, slug):
    profile = db.scalar(select(TravelProfile).filter_by(slug=slug, public=True))
    if not profile:
        raise HTTPException(404, "Профиль закрыт или не найден.")
    return profile


def stories(db, *, owner=None, profile=None, follower=None, offset=0):
    stmt = (select(Story, TravelProfile, Attraction.name, Attraction.slug, Attraction.is_active)
            .select_from(Story).join(Visit, Story.visit_id == Visit.id)
            .join(TravelProfile, Visit.user_id == TravelProfile.user_id)
            .join(Attraction, Visit.attraction_id == Attraction.id)
            .order_by(Story.created_at.desc(), Story.id.desc()))
    if owner is not None:
        stmt = stmt.where(TravelProfile.user_id == owner)
    else:
        stmt = stmt.where(Story.hidden.is_(False), TravelProfile.public.is_(True),
                          Attraction.is_active.is_(True)).limit(20).offset(offset)
    if profile is not None:
        stmt = stmt.where(TravelProfile.user_id == profile.user_id)
    if follower is not None:
        stmt = stmt.where(TravelProfile.user_id.in_(
            select(Subscription.author_id).where(Subscription.follower_id == follower)))
    return [dict(id=post.id, author=author(writer), body=post.body, created_at=post.created_at,
                 place=name, slug=slug if active else None,
                 **({"visit_id": post.visit_id, "hidden": post.hidden} if owner is not None else {}))
            for post, writer, name, slug, active in db.execute(stmt)]


def commit(db):
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Данные уже изменились. Обновите страницу.") from exc


def router(authenticate, check_origin):
    def no_cache(response: Response):
        response.headers.update(PRIVATE)

    api = APIRouter(prefix="/community", tags=["Сообщество"],
                    dependencies=[Depends(check_origin), Depends(no_cache)])

    @api.get("/profiles")
    def directory(db: Session = Depends(get_db)):
        return [author(p) for p in db.scalars(select(TravelProfile).filter_by(public=True)
                                             .order_by(TravelProfile.name, TravelProfile.slug))]

    @api.get("/profiles/{slug}")
    def profile(slug: str, offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
        item = public_profile(db, slug)
        return dict(profile=author(item), stories=stories(db, profile=item, offset=offset))

    @api.get("/stories")
    def latest(offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
        return stories(db, offset=offset)

    @api.get("/feed")
    def feed(offset: int = Query(0, ge=0), user=Depends(authenticate), db: Session = Depends(get_db)):
        return stories(db, follower=user["id"], offset=offset)

    @api.get("/me")
    def self_profile(user=Depends(authenticate), db: Session = Depends(get_db)):
        uid = user["id"]
        item = db.get(TravelProfile, uid)
        follows = db.scalars(select(TravelProfile).join(Subscription, Subscription.author_id == TravelProfile.user_id)
                             .where(Subscription.follower_id == uid, TravelProfile.public.is_(True)))
        return dict(profile=dict(**author(item), public=item.public) if item else None,
                    following=[author(p) for p in follows], stories=stories(db, owner=uid))

    @api.patch("/me", status_code=204)
    def configure(data: ProfileInput, user=Depends(authenticate), db: Session = Depends(get_db)):
        uid = user["id"]
        item = db.get(TravelProfile, uid, with_for_update=True) or TravelProfile(user_id=uid, slug=uuid4().hex)
        item.name, item.about, item.public = data.name, data.about, data.public
        db.add(item)
        commit(db)

    @api.post("/subscriptions/{slug}", status_code=204)
    def follow(slug: str, user=Depends(authenticate), db: Session = Depends(get_db)):
        uid = user["id"]
        target = public_profile(db, slug)
        if target.user_id == uid:
            raise HTTPException(422, "Нельзя подписаться на свой профиль.")
        if not db.get(Subscription, (uid, target.user_id)):
            db.add(Subscription(follower_id=uid, author_id=target.user_id))
            notices.send(db, target.user_id, "follows", "На ваши рассказы подписался путешественник.", "/community?tab=me")
            commit(db)

    @api.delete("/subscriptions/{slug}", status_code=204)
    def unfollow(slug: str, user=Depends(authenticate), db: Session = Depends(get_db)):
        target = db.scalar(select(TravelProfile.user_id).filter_by(slug=slug))
        if target is not None and (link := db.get(Subscription, (user["id"], target))):
            db.delete(link)
            commit(db)

    @api.post("/stories/{visit_id}", status_code=204)
    def publish(visit_id: int, data: StoryInput, user=Depends(authenticate), db: Session = Depends(get_db)):
        profile = db.get(TravelProfile, user["id"], with_for_update=True)
        if not profile or not profile.public:
            raise HTTPException(403, "Чтобы опубликовать рассказ, откройте профиль.")
        visit = owned_visit(db, user["id"], visit_id, lock=True)
        active_place(db, visit.attraction_id)
        post = db.scalar(select(Story).filter_by(visit_id=visit.id).with_for_update())
        if not post:
            post = Story(visit_id=visit.id)
            notices.published(db, user["id"])
        elif post.hidden:
            raise HTTPException(403, "Рассказ скрыт модератором.")
        post.body = data.body
        db.add(post)
        commit(db)

    @api.delete("/stories/{visit_id}", status_code=204)
    def withdraw(visit_id: int, user=Depends(authenticate), db: Session = Depends(get_db)):
        owned_visit(db, user["id"], visit_id, lock=True)
        post = db.scalar(select(Story).filter_by(visit_id=visit_id))
        if post:
            db.delete(post)
            commit(db)

    return api
