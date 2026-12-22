"""Infrastructure data. Trip stops keep their own copy of a chosen map point."""
from datetime import date
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import ConfigDict, Field, StrictBool, field_validator
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.events import today
from app.itineraries import Point
from app.models import Facility, Region
from app.schemas import photo_url

Kind = Literal["hotel", "cafe", "camp", "parking", "fuel"]
SNAPSHOT = Path(__file__).resolve().parents[1] / "data/facilities.json"


class FacilityData(Point):
    model_config = ConfigDict(from_attributes=True, strict=False)
    kind: Kind
    region_id: int = Field(gt=0, strict=True)
    name: str | None = Field(None, min_length=1, max_length=180)
    address: str | None = Field(None, max_length=300)
    hours: str | None = Field(None, max_length=250)
    paid: StrictBool | None = None
    source: str = Field(max_length=1000)
    observed: date
    active: StrictBool = False

    @field_validator("source")
    @classmethod
    def link(cls, value):
        return photo_url(value)


class FacilityView(FacilityData):
    id: int


def save(db, item, data):
    if data.observed > today():
        raise HTTPException(422, "Укажите дату данных не позднее сегодняшнего дня.")
    if not db.get(Region, data.region_id):
        raise HTTPException(422, "Территория не найдена.")
    for key, value in data.model_dump().items():
        setattr(item, key, value)
    db.add(item)
    db.commit()
    return item


def router(require_admin, check_origin):
    api = APIRouter(tags=["Инфраструктура"])

    @api.get("/facilities", response_model=list[FacilityView])
    def listing(kind: Kind | None = None, region_id: int | None = Query(None, gt=0), db: Session = Depends(get_db)):
        stmt = select(Facility).where(Facility.active.is_(True))
        if kind:
            stmt = stmt.where(Facility.kind == kind)
        if region_id:
            children = select(Region.id).where(Region.parent_id == region_id)
            stmt = stmt.where(or_(Facility.region_id == region_id, Facility.region_id.in_(children)))
        return db.scalars(stmt.order_by(Facility.name, Facility.id)).all()

    @api.get("/facilities/snapshot")
    def snapshot():
        return FileResponse(SNAPSHOT, filename="bashgid-facilities-osm.json", media_type="application/json")

    @api.get("/facilities/{key}", response_model=FacilityView)
    def detail(key: int, db: Session = Depends(get_db)):
        item = db.get(Facility, key)
        if not item or not item.active:
            raise HTTPException(404, "Объект недоступен.")
        return item

    admin = APIRouter(prefix="/admin/facilities", dependencies=[Depends(require_admin), Depends(check_origin)])

    @admin.get("", response_model=list[FacilityView])
    def manage(db: Session = Depends(get_db)):
        return db.scalars(select(Facility).order_by(Facility.id.desc())).all()

    @admin.post("", response_model=FacilityView, status_code=201)
    def create(data: FacilityData, db: Session = Depends(get_db)):
        return save(db, Facility(), data)

    @admin.patch("/{key}", response_model=FacilityView)
    def edit(key: int, data: FacilityData, db: Session = Depends(get_db)):
        item = db.get(Facility, key, with_for_update=True)
        if not item:
            raise HTTPException(404, "Объект не найден.")
        return save(db, item, data)

    api.include_router(admin)
    return api
