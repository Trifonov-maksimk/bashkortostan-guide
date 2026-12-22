"""Private traveler data. User IDs always come from the authenticated session."""
import logging
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, StrictBool
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload
from starlette.concurrency import run_in_threadpool

from app import media, review_photos
from app.database import get_db
from app.models import (Attraction, CommunitySubmission, PersonalRoute, PlaceMark, Region,
                        RouteMark, RouteStop, TouristRoute, Visit)

UFA = timezone(timedelta(hours=5))
SHIKHANS = {"toratau", "kushtau", "yuraktau"}
PRIVATE = {"Cache-Control": "private, no-store"}
ACTIVE_ROUTE = (
    TouristRoute.is_active.is_(True),
    ~TouristRoute.stops.any(RouteStop.attraction.has(Attraction.is_active.is_(False))),
)


class Mark(BaseModel, extra="forbid"):
    field: Literal["favorite", "wanted", "completed"]
    value: StrictBool


class Entry(BaseModel, extra="forbid", str_strip_whitespace=True):
    attraction_id: int = Field(gt=0)
    visited_on: date
    notes: str = Field(default="", max_length=3000)
    rating: int | None = Field(default=None, ge=1, le=5)


def summary(db: Session, uid: int, passport: bool):
    marks = db.scalars(select(PlaceMark).join(Attraction).where(
        PlaceMark.user_id == uid, Attraction.is_active.is_(True))).all()
    visits = db.execute(select(Attraction.id, Attraction.slug, Attraction.region_id)
                        .join(Visit).where(Visit.user_id == uid, Attraction.is_active.is_(True))
                        .distinct()).all()
    routes = db.execute(select(RouteMark, TouristRoute.name).join(TouristRoute)
                        .where(RouteMark.user_id == uid, *ACTIVE_ROUTE)).all()
    personal = db.scalars(select(PersonalRoute).where(
        PersonalRoute.user_id == uid, PersonalRoute.favorite | PersonalRoute.completed)).all()
    marked_routes = [
        dict(id=m.route_id, kind="routes", name=name, favorite=m.favorite, completed=m.completed)
        for m, name in routes
    ] + [
        dict(id=m.id, kind="trips", name=m.name, favorite=m.favorite, completed=m.completed)
        for m in personal
    ]
    result = dict(
        favorites=[m.attraction_id for m in marks if m.favorite],
        wanted=[m.attraction_id for m in marks if m.wanted],
        visited=[v.id for v in visits], routes=marked_routes,
    )
    if not passport:
        return result

    areas = db.scalars(select(Region)).all()
    explored = {v.region_id for v in visits}
    explored.update({r.parent_id for r in areas if r.id in explored and r.parent_id})
    cities = {r.id for r in areas if r.region_type == "город"}
    districts = {r.id for r in areas if r.region_type == "район"}
    photos = db.scalars(select(CommunitySubmission.photos).where(
        CommunitySubmission.user_id == uid, CommunitySubmission.kind == "comment",
        CommunitySubmission.status == "approved", CommunitySubmission.photos.is_not(None)))
    result["passport"] = dict(
        places=db.scalar(select(func.count()).select_from(Attraction).where(Attraction.is_active.is_(True))),
        regions=sorted(explored), cities=len(cities & explored), districts=len(districts & explored),
        total_cities=len(cities), total_districts=len(districts),
        published_photos=sum(len(images or []) for images in photos),
        shikhans=len({v.slug for v in visits} & SHIKHANS),
    )
    return result


def active_place(db, place_id):
    if not db.scalar(select(Attraction.id).where(Attraction.id == place_id, Attraction.is_active.is_(True))):
        raise HTTPException(404, "Место недоступно.")


def change_mark(db, uid, kind, item_id, mark):
    if kind == "places":
        if mark.field == "completed":
            raise HTTPException(422, "Для посещения добавьте запись в дневник.")
        active_place(db, item_id)
        item = db.get(PlaceMark, (uid, item_id)) or PlaceMark(user_id=uid, attraction_id=item_id)
    else:
        if mark.field == "wanted":
            raise HTTPException(422, "Для маршрута используйте избранное.")
        if kind == "trips":
            item = db.scalar(select(PersonalRoute).where(
                PersonalRoute.id == item_id, PersonalRoute.user_id == uid))
            if not item:
                raise HTTPException(404, "Поездка не найдена.")
        else:
            if not db.scalar(select(TouristRoute.id).where(TouristRoute.id == item_id, *ACTIVE_ROUTE)):
                raise HTTPException(404, "Маршрут недоступен.")
            item = db.get(RouteMark, (uid, item_id)) or RouteMark(user_id=uid, route_id=item_id)
    setattr(item, mark.field, mark.value)
    if kind == "trips" or item.favorite or getattr(item, "wanted" if kind == "places" else "completed"):
        db.add(item)
    elif item in db:
        db.delete(item)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Отметки изменились. Обновите страницу.") from exc


def owned_visit(db, uid, entry_id, lock=False):
    stmt = select(Visit).where(Visit.id == entry_id, Visit.user_id == uid)
    item = db.scalar(stmt.with_for_update() if lock else stmt)
    if not item:
        raise HTTPException(404, "Запись не найдена.")
    return item


def directory(entry_id):
    return media.MEDIA_DIR / "diary" / str(entry_id)


def cleanup(entry_id, urls):
    for url in urls:
        name = url.rsplit("/", 1)[-1]
        if media.FILENAME.fullmatch(name):
            try:
                (directory(entry_id) / name).unlink(missing_ok=True)
            except OSError:
                logging.getLogger(__name__).warning("Failed to remove diary attachment %d", entry_id)


def save_entry(db, uid, entry_id, data, files):
    if data.visited_on > datetime.now(UFA).date() or data.visited_on.year < 1900:
        raise HTTPException(422, "Укажите дату посещения с 1900 года по сегодняшний день.")
    images = files.normalized()
    creating = entry_id is None
    if creating:
        active_place(db, data.attraction_id)
        item = Visit(user_id=uid, attraction_id=data.attraction_id, photos=[])
        db.add(item)
    else:
        item = owned_visit(db, uid, entry_id, lock=True)
        if data.attraction_id != item.attraction_id:
            raise HTTPException(422, "Нельзя перенести запись в другое место.")
    previous = set(item.photos)
    if set(files.keep) - previous:
        raise HTTPException(422, "Фотография не принадлежит записи.")
    item.notes, item.visited_on, item.rating = data.notes, data.visited_on, data.rating
    urls = files.keep.copy()
    try:
        db.flush()
        entry_id = item.id
        for image in images:
            name = media.save_image(image, directory(entry_id))
            urls.append(f"/media/diary/{entry_id}/{name}")
        item.photos = list(dict.fromkeys(urls))
        if creating:
            mark = db.get(PlaceMark, (uid, data.attraction_id))
            if mark and mark.wanted:
                if mark.favorite:
                    mark.wanted = False
                else:
                    db.delete(mark)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        cleanup(entry_id, set(urls) - previous)
        raise HTTPException(409, "Это место уже есть в дневнике за выбранную дату.") from exc
    except Exception:
        db.rollback()
        cleanup(entry_id, set(urls) - previous)
        raise
    cleanup(entry_id, previous - set(urls))
    return {"id": entry_id}


def router(authenticate, check_origin):
    def private(response: Response):
        response.headers.update(PRIVATE)

    api = APIRouter(tags=["Мой Башкортостан"], dependencies=[Depends(check_origin), Depends(private)])

    @api.get("/traveler")
    def overview(passport: bool = False, db: Session = Depends(get_db), user=Depends(authenticate)):
        return summary(db, user["id"], passport)

    @api.patch("/traveler/marks/{kind}/{item_id}", status_code=204)
    def mark(kind: Literal["places", "routes", "trips"], item_id: int, data: Mark,
             db: Session = Depends(get_db), user=Depends(authenticate)):
        change_mark(db, user["id"], kind, item_id, data)

    @api.get("/traveler/visits")
    def entries(db: Session = Depends(get_db), user=Depends(authenticate)):
        rows = db.scalars(select(Visit).options(joinedload(Visit.attraction))
                          .where(Visit.user_id == user["id"])
                          .order_by(Visit.visited_on.desc(), Visit.id.desc()))
        return [dict(id=v.id, attraction_id=v.attraction_id, name=v.attraction.name,
                     slug=v.attraction.slug if v.attraction.is_active else None,
                     visited_on=v.visited_on, notes=v.notes, rating=v.rating, photos=v.photos)
                for v in rows]

    async def write(request, db, user, entry_id=None):
        async with review_photos.read_form(request, Entry, "Проверьте дату, место, оценку и заметку.") as (data, files):
            return await run_in_threadpool(save_entry, db, user["id"], entry_id, data, files)

    @api.post("/traveler/visits", status_code=201)
    async def create(request: Request, db: Session = Depends(get_db), user=Depends(authenticate)):
        return await write(request, db, user)

    @api.patch("/traveler/visits/{entry_id}")
    async def update(entry_id: int, request: Request, db: Session = Depends(get_db), user=Depends(authenticate)):
        return await write(request, db, user, entry_id)

    @api.delete("/traveler/visits/{entry_id}", status_code=204)
    def remove(entry_id: int, db: Session = Depends(get_db), user=Depends(authenticate)):
        item = owned_visit(db, user["id"], entry_id, lock=True)
        photos = item.photos
        db.delete(item)
        db.commit()
        cleanup(entry_id, photos)

    @api.get("/media/diary/{entry_id}/{filename}")
    def photo(entry_id: int, filename: str, db: Session = Depends(get_db), user=Depends(authenticate)):
        item = owned_visit(db, user["id"], entry_id)
        path = directory(entry_id) / filename
        if (not media.FILENAME.fullmatch(filename) or
                f"/media/diary/{entry_id}/{filename}" not in item.photos or not path.is_file()):
            raise HTTPException(404, "Фотография не найдена.")
        return FileResponse(path, media_type="image/webp", headers={**PRIVATE, "X-Content-Type-Options": "nosniff"})

    return api
