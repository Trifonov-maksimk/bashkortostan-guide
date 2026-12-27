"""Private journey progress. GPS samples stay on device."""
from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field, StrictBool, model_validator
from sqlalchemy import select, tuple_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import companions, events
from app.database import get_db
from app.itineraries import Mode, Point
from app.models import Attraction, JourneyProgress, Visit, PlaceMark

Key = Annotated[int, Field(strict=True, gt=0, le=2147483647)]
Label = Annotated[str, Field(min_length=1, max_length=300)]
Category = Literal["fuel", "tickets", "lodging", "meals", "other"]
Money = Annotated[float, Field(ge=0, le=1e15, allow_inf_nan=False)]


class Form(BaseModel, extra="forbid", str_strip_whitespace=True):
    pass


class Stop(Form):
    id: Label
    name: Label
    day: int = Field(ge=0, le=30, strict=True)
    point: Point | None
    place: Key | None
    region: Key | None
    status: Literal["planned", "visited", "skipped"]
    visited: date | None
    diary: StrictBool
    minutes: int = Field(ge=0, le=1440, strict=True)

    @model_validator(mode="after")
    def completion(self):
        if (self.status == "visited") != bool(self.visited) or self.diary and not (self.visited and self.place):
            raise ValueError("Проверьте отметку о посещении")
        if self.visited and not date(1900, 1, 1) <= self.visited <= events.today():
            raise ValueError("Проверьте дату посещения")
        return self


class Expense(Form):
    id: Label
    cost: int = Field(strict=True, ge=1, le=100_000_000_000)
    category: Category
    payer: int = Field(strict=True, ge=0)
    note: str = Field(max_length=160)
    date_paid: date


class Progress(Form):
    name: Label
    mode: Mode
    started: date
    finished: date | None
    paused: StrictBool
    day: int = Field(strict=True, ge=0)
    days: int = Field(strict=True, ge=1, le=31)
    plan_revision: Key
    stops: list[Stop] = Field(max_length=465)
    people: list[Annotated[str, Field(max_length=60)]] = Field(min_length=1, max_length=500)
    expenses: list[Expense] = Field(max_length=1000)
    amounts: dict[Category, Money] = Field(min_length=5)
    budget: Money
    badges: list[Label] = Field(max_length=50)

    @model_validator(mode="after")
    def consistent(self):
        if self.day >= self.days or any(s.day >= self.days for s in self.stops):
            raise ValueError("Неизвестный день")
        for rows in (self.stops, self.expenses):
            if len(set(x.id for x in rows)) != len(rows):
                raise ValueError("Повтор идентификатора")
        if any(x.payer >= len(self.people) for x in self.expenses):
            raise ValueError("Неизвестный плательщик")
        if self.finished and (self.paused or any(s.status == "planned" for s in self.stops)):
            raise ValueError("Программа не завершена")
        return self


class Change(Form):
    uid: Key
    revision: int = Field(ge=0, strict=True)
    mutation: UUID
    state: Progress


def record(db, uid, state, previous):
    old = {(s["place"], s["visited"]) for s in previous.get("stops", []) if s["diary"]}
    pairs = {(s.place, s.visited) for s in state.stops if s.diary and (s.place, s.visited.isoformat()) not in old}
    if not pairs:
        return
    ids = {key for key, _ in pairs}
    active = set(db.scalars(select(Attraction.id).where(Attraction.id.in_(ids), Attraction.is_active.is_(True))))
    if active != ids:
        raise HTTPException(422, "Место недоступно. Отключите перенос в дневник для этой остановки.")
    existing = set(db.execute(select(Visit.attraction_id, Visit.visited_on).where(
        Visit.user_id == uid, tuple_(Visit.attraction_id, Visit.visited_on).in_(pairs))).tuples())
    for place, day in pairs - existing:
        db.add(Visit(user_id=uid, attraction_id=place, visited_on=day, photos=[], notes=state.name))
    for mark in db.scalars(select(PlaceMark).where(PlaceMark.user_id == uid, PlaceMark.attraction_id.in_(ids),
                                                  PlaceMark.wanted.is_(True))):
        if mark.favorite:
            mark.wanted = False
        else:
            db.delete(mark)


def view(uid, item):
    return dict(uid=uid, revision=item.revision if item else 0, state=item.state if item else None,
                mutation=item.mutation if item else None)


def install(api, authenticate):
    @api.get("/{key}/progress")
    def read(key: int, user=Depends(authenticate), db: Session = Depends(get_db)):
        uid = user["id"]
        companions.access(db, uid, key)
        return view(uid, db.get(JourneyProgress, (key, uid)))

    @api.patch("/{key}/progress")
    def update(key: int, data: Change, user=Depends(authenticate), db: Session = Depends(get_db)):
        uid = user["id"]
        if uid != data.uid:
            raise HTTPException(403, "Войдите в аккаунт, с которого начато путешествие.")
        journey, _ = companions.access(db, uid, key, lock=True)
        item = db.get(JourneyProgress, (key, uid))
        if item and item.mutation == str(data.mutation):
            return view(uid, item)
        if data.revision != (item.revision if item else 0):
            raise HTTPException(409, "Прогресс изменён на другом устройстве.")
        if not item:
            if journey.revision != data.state.plan_revision:
                raise HTTPException(409, "Перед стартом обновите план.")
            item = JourneyProgress(journey_id=key, user_id=uid)
        record(db, uid, data.state, item.state or {})
        item.state = data.state.model_dump(mode="json")
        item.mutation = str(data.mutation)
        item.revision = data.revision + 1
        db.add(item)
        try:
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            raise HTTPException(409, "Дневник изменён. Повторите синхронизацию.") from exc
        return view(uid, item)
