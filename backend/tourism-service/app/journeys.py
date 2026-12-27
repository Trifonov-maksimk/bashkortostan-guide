"""Private multi-day journeys with optional collaborative editing."""
from datetime import date, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, StrictBool, model_validator
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import companions, events, notices, progress
from app.database import get_db
from app.itineraries import Mode, Point
from app.models import Attraction, Event, Journey, JourneyAccess, PlaceMark, Visit

Clock = Annotated[str, Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]
Money = Annotated[float, Field(ge=0, le=1_000_000_000, allow_inf_nan=False)]
Key = Annotated[int, Field(gt=0, le=2147483647, strict=True)]
Title = Annotated[str, Field(min_length=1, max_length=240)]


class Form(BaseModel, extra="forbid", str_strip_whitespace=True):
    pass


class Stop(Form):
    title: Title
    place_id: Key | None = None
    event_id: Key | None = None
    point: Point | None = None
    minutes: int = Field(ge=0, le=1440, strict=True)
    at: Clock | None = None
    ticket: Money | None = None

    @model_validator(mode="after")
    def one_source(self):
        if sum(x is not None for x in (self.place_id, self.event_id, self.point)) > 1:
            raise ValueError("Для остановки выберите один источник")
        return self


class Day(Form):
    time: Clock
    origin: Stop | None = None
    stops: list[Stop] = Field(max_length=15)

    @model_validator(mode="after")
    def valid_start(self):
        if self.origin and (self.origin.event_id or not (self.origin.place_id or self.origin.point)):
            raise ValueError("Выберите точку старта")
        return self


class Costs(Form):
    consumption: float = Field(ge=0, le=1000)
    litre: Money
    room: Money
    meals: Money
    other: Money
    fuel: Money | None = None
    tickets: Money | None = None


class Task(Form):
    title: Title
    done: StrictBool


class Plan(Form):
    name: Title
    start: date = Field(ge=date(1900, 1, 1), le=date(9998, 12, 31))
    people: int = Field(ge=1, le=500, strict=True)
    budget: Money
    mode: Mode
    draft: StrictBool
    days: list[Day] = Field(min_length=1, max_length=31)
    costs: Costs
    checklist: list[Task] = Field(max_length=150)


class Change(Form):
    revision: Key
    plan: Plan


class Selection(Form):
    day: int = Field(ge=0, le=30, strict=True)
    place_id: Key


class Journal(Form):
    revision: Key
    visits: list[Selection] = Field(min_length=1, max_length=465)
    notes: str = Field(default="", max_length=2700)


def owned(db, uid, key, revision=None, *, lock=False):
    stmt = select(Journey).filter_by(id=key, user_id=uid)
    item = db.scalar(stmt.with_for_update() if lock or revision is not None else stmt)
    if not item:
        raise HTTPException(404, "Путешествие не найдено.")
    check_revision(item, revision)
    return item


def check_revision(item, revision):
    if revision is not None and item.revision != revision:
        raise HTTPException(409, "План уже изменён. Обновите страницу перед повторным сохранением.")


def references(plan):
    stops = [s for d in plan.days for s in [d.origin, *d.stops] if s]
    return {s.place_id for s in stops if s.place_id}, {s.event_id for s in stops if s.event_id}


def save(db, item, plan, role="owner", actor=None):
    places, shows = references(plan)
    # Archived stops in a previously saved plan may be kept for reference.
    if item.id:
        previous_places, previous_shows = references(Plan.model_validate(item.plan))
        places -= previous_places
        shows -= previous_shows
    if places and set(db.scalars(select(Attraction.id).where(
            Attraction.id.in_(places), Attraction.is_active.is_(True)))) != places:
        raise HTTPException(422, "Одно из мест больше недоступно.")
    if shows and {e.id for e in db.scalars(events.query().where(
            Event.id.in_(shows), Event.status == "published"))} != shows:
        raise HTTPException(422, "Одно из событий недоступно или отменено.")
    item.plan = plan.model_dump(mode="json")
    item.revision = (item.revision or 0) + 1
    if actor is not None:
        notices.journey(db, item, actor)
    db.add(item)
    db.commit()
    return view(item, role)


def view(item, role="owner"):
    return dict(id=item.id, revision=item.revision, plan=item.plan, role=role)


def record(db, item, data, uid):
    plan = Plan.model_validate(item.plan)
    if plan.draft or plan.start + timedelta(days=len(plan.days) - 1) > events.today():
        raise HTTPException(422, "Дождитесь последнего дня запланированной поездки.")
    _, shows = references(plan)
    venues = {e.id: e.attraction_id for e in db.scalars(events.query().where(
        Event.id.in_(shows), Event.status == "published"))} if shows else {}
    allowed = {(i, s.place_id or venues.get(s.event_id)) for i, day in enumerate(plan.days) for s in day.stops}
    selected = {(v.day, v.place_id) for v in data.visits}
    if not selected <= allowed:
        raise HTTPException(422, "Выберите остановки из сохранённого плана.")
    ids = {place for _, place in selected}
    if set(db.scalars(select(Attraction.id).where(Attraction.id.in_(ids), Attraction.is_active.is_(True)))) != ids:
        raise HTTPException(422, "Одно из мест недоступно.")
    previous = set(db.execute(select(Visit.visited_on, Visit.attraction_id).where(
        Visit.user_id == uid, Visit.attraction_id.in_(ids), Visit.visited_on >= plan.start,
        Visit.visited_on <= plan.start + timedelta(days=len(plan.days) - 1))).tuples())
    count = 0
    for index, place in selected:
        day = plan.start + timedelta(days=index)
        if (day, place) not in previous:
            db.add(Visit(user_id=uid, attraction_id=place, visited_on=day, photos=[],
                         notes=(plan.name + "\n" + data.notes).strip()))
            count += 1
    for mark in db.scalars(select(PlaceMark).where(PlaceMark.user_id == uid,
                           PlaceMark.attraction_id.in_(ids), PlaceMark.wanted.is_(True))):
        if mark.favorite:
            mark.wanted = False
        else:
            db.delete(mark)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Дневник изменился. Повторите перенос.") from exc
    return {"added": count, "existing": len(selected) - count}


def router(authenticate, check_origin):
    def private(response: Response):
        response.headers["Cache-Control"] = "private, no-store"

    api = APIRouter(prefix="/journeys", tags=["Путешествия"], dependencies=[Depends(check_origin), Depends(private)])

    @api.get("")
    def listing(user=Depends(authenticate), db: Session = Depends(get_db)):
        uid = user["id"]
        stmt = select(Journey, JourneyAccess.role).outerjoin(JourneyAccess, (
            (JourneyAccess.journey_id == Journey.id) & (JourneyAccess.user_id == uid)
        )).where(or_(Journey.user_id == uid, JourneyAccess.id.is_not(None))).order_by(Journey.id.desc())
        return [view(item, role or "owner") for item, role in db.execute(stmt)]

    @api.post("", status_code=201)
    def create(data: Plan, user=Depends(authenticate), db: Session = Depends(get_db)):
        return save(db, Journey(user_id=user["id"]), data)

    @api.get("/{key}")
    def detail(key: int, user=Depends(authenticate), db: Session = Depends(get_db)):
        return view(*companions.access(db, user["id"], key))

    @api.patch("/{key}")
    def update(key: int, data: Change, user=Depends(authenticate), db: Session = Depends(get_db)):
        item, role = companions.access(db, user["id"], key, lock=True)
        if role == "viewer":
            raise HTTPException(403, "У вас есть доступ только для просмотра.")
        check_revision(item, data.revision)
        return save(db, item, data.plan, role, user["id"])

    @api.delete("/{key}", status_code=204)
    def remove(key: int, revision: int, user=Depends(authenticate), db: Session = Depends(get_db)):
        item = owned(db, user["id"], key, revision)
        notices.journey(db, item, user["id"], removed=True)
        db.delete(item)
        db.commit()

    @api.post("/{key}/journal")
    def journal(key: int, data: Journal, user=Depends(authenticate), db: Session = Depends(get_db)):
        item, _ = companions.access(db, user["id"], key, lock=True)
        check_revision(item, data.revision)
        return record(db, item, data, user["id"])

    companions.install(api, authenticate, owned)
    progress.install(api, authenticate)
    return api
