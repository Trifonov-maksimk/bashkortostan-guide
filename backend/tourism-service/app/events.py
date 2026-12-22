"""Event schedules use local calendar dates and wall-clock times in Ufa."""
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.models import Attraction, Event, Region
from app.schemas import AttractionResponse, RegionResponse, photo_url

UFA = timezone(timedelta(hours=5))
Category = Literal["festival", "concert", "theatre", "exhibition", "sport", "other"]


def today():
    return datetime.now(UFA).date()


class EventData(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, from_attributes=True)

    name: str = Field(min_length=2, max_length=200)
    category: Category
    description: str = Field(min_length=10, max_length=5000)
    venue: str = Field(min_length=2, max_length=300)
    region_id: int = Field(gt=0)
    attraction_id: int | None = Field(None, gt=0)
    start_date: date
    end_date: date
    start_time: time | None = None
    closed_days: list[Annotated[int, Field(strict=True, ge=0, le=6)]] = Field(default_factory=list, max_length=6)
    price: str | None = Field(None, max_length=150)
    source: str = Field(max_length=1000)
    checked: date
    status: Literal["draft", "published", "cancelled"] = "draft"

    @field_validator("source")
    @classmethod
    def valid_source(cls, value):
        return photo_url(value)

    @model_validator(mode="after")
    def dates(self):
        span = (self.end_date - self.start_date).days
        if not any((self.start_date.weekday() + i) % 7 not in self.closed_days for i in range(min(span + 1, 7))):
            raise ValueError("В указанном периоде нет дней показа")
        if self.start_time and (self.start_time.tzinfo or self.start_time.second or self.start_time.microsecond):
            raise ValueError("Укажите местное время до минут")
        return self


class EventView(EventData):
    id: int
    region: RegionResponse
    attraction: AttractionResponse | None


def query(public=True):
    stmt = select(Event).options(joinedload(Event.region), joinedload(Event.attraction).joinedload(Attraction.category),
                                 joinedload(Event.attraction).joinedload(Attraction.region))
    if public:
        stmt = stmt.where(Event.status.in_(("published", "cancelled")), or_(
            Event.attraction_id.is_(None),
            Event.attraction.has((Attraction.is_active.is_(True)) & (Attraction.region_id == Event.region_id))))
    return stmt.order_by(Event.start_date, Event.start_time, Event.id)


def save(db, item, data):
    if data.checked > today():
        raise HTTPException(422, "Дата проверки источника не может быть в будущем.")
    if not db.get(Region, data.region_id):
        raise HTTPException(422, "Территория не найдена.")
    if data.attraction_id:
        place = db.get(Attraction, data.attraction_id)
        if not place or not place.is_active or place.region_id != data.region_id:
            raise HTTPException(422, "Выберите доступное место в указанной территории.")
    for field, value in data.model_dump().items():
        setattr(item, field, value)
    db.add(item)
    db.commit()
    return db.scalar(query(False).where(Event.id == item.id))


def router(require_admin, check_origin):
    api = APIRouter(tags=["Афиша"])

    @api.get("/events", response_model=list[EventView])
    def calendar(day: date | None = None, region_id: int | None = Query(None, gt=0),
                 attraction_id: int | None = Query(None, gt=0), category: Category | None = None,
                 db: Session = Depends(get_db)):
        start = day or today()
        stmt = query().where(Event.end_date >= start)
        if day:
            stmt = stmt.where(Event.start_date <= day)
        if region_id:
            children = select(Region.id).where(Region.parent_id == region_id)
            stmt = stmt.where(or_(Event.region_id == region_id, Event.region_id.in_(children)))
        if attraction_id:
            stmt = stmt.where(Event.attraction_id == attraction_id)
        if category:
            stmt = stmt.where(Event.category == category)
        return [item for item in db.scalars(stmt) if not day or day.weekday() not in item.closed_days]

    @api.get("/events/{event_id}", response_model=EventView)
    def detail(event_id: int, db: Session = Depends(get_db)):
        item = db.scalar(query().where(Event.id == event_id))
        if not item:
            raise HTTPException(404, "Событие не найдено.")
        return item

    admin = APIRouter(prefix="/admin/events", dependencies=[Depends(require_admin), Depends(check_origin)])

    @admin.get("", response_model=list[EventView])
    def manage(db: Session = Depends(get_db)):
        return db.scalars(query(False)).all()

    @admin.post("", response_model=EventView, status_code=201)
    def create(data: EventData, db: Session = Depends(get_db)):
        return save(db, Event(), data)

    @admin.patch("/{event_id}", response_model=EventView)
    def edit(event_id: int, data: EventData, db: Session = Depends(get_db)):
        item = db.get(Event, event_id, with_for_update=True)
        if not item:
            raise HTTPException(404, "Событие не найдено.")
        return save(db, item, data)

    api.include_router(admin)
    return api
