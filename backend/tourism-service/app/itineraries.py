"""Road routing, private plans and publishing curated itineraries."""
import asyncio
import math
import os
from typing import Annotated, Literal
from uuid import uuid4

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Attraction, PersonalRoute, RouteStop, TouristRoute

ROUTING_URL = os.getenv("ROUTING_URL", "http://routing:8002").rstrip("/")
Mode = Literal["auto", "pedestrian"]
Name = Annotated[str, Field(min_length=1, max_length=200)]
Distance = Annotated[float, Field(ge=0, allow_inf_nan=False)]
Longitude = Annotated[float, Field(ge=-180, le=180, allow_inf_nan=False)]
Latitude = Annotated[float, Field(ge=-90, le=90, allow_inf_nan=False)]
LngLat = tuple[Longitude, Latitude]
MAX_STOPS = 15


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)


class Point(Input):
    latitude: float = Field(ge=51.5, le=56.6)
    longitude: float = Field(ge=53, le=60.01)


class Directions(Input):
    travel_mode: Mode
    points: list[Point] = Field(min_length=2, max_length=MAX_STOPS)

    @model_validator(mode="after")
    def distinct_neighbors(self):
        if any(a == b for a, b in zip(self.points, self.points[1:])):
            raise ValueError("Соседние остановки совпадают")
        return self


class Leg(BaseModel):
    distance: Distance  # metres
    duration: Distance  # seconds


class Line(BaseModel):
    type: Literal["LineString"]
    coordinates: list[LngLat] = Field(min_length=2)


class RoadPath(Leg):
    legs: list[Leg]
    geometry: Line


class Waypoint(BaseModel):
    location: LngLat
    distance: Distance


class Result(BaseModel):
    route: RoadPath
    waypoints: list[Waypoint]


def locations(data: Directions):
    return [{"lat": p.latitude, "lon": p.longitude, "type": "break", "search_cutoff": 10000}
            for p in data.points]


async def request_path(client: httpx.AsyncClient, data: Directions) -> Result:
    # Valhalla's OSRM-compatible format exposes GeoJSON and offsets to the road.
    payload = {
        "locations": locations(data),
        "costing": data.travel_mode, "format": "osrm", "shape_format": "geojson",
        "units": "kilometers", "directions_type": "none", "generalize": 3,
    }
    response = await client.post(f"{ROUTING_URL}/route", json=payload)
    if response.status_code in (400, 404, 422):
        if b"DistanceExceeded" in response.content:
            if len(data.points) > 2:
                return await long_trip(client, data)
            raise HTTPException(422, "Слишком длинный переход. Добавьте промежуточную остановку или смените режим.")
        raise HTTPException(422, "Не удалось связать точки дорогами. Выберите остановки ближе к дороге, "
                            "сократите маршрут или смените способ передвижения.")
    response.raise_for_status()
    body = response.json()
    result = Result(route=body["routes"][0], waypoints=body["waypoints"])
    if len(result.route.legs) != len(data.points) - 1 or len(result.waypoints) != len(data.points):
        raise ValueError("Incomplete route")
    if any(leg.distance < 1 for leg in result.route.legs):
        raise HTTPException(422, "Две соседние остановки ведут к одной точке на дороге. Измените одну из них.")
    return result


async def long_trip(client: httpx.AsyncClient, data: Directions) -> Result:
    """Split only at requested stops. Never draw connectors across disconnected roads."""
    coordinates, waypoints, legs = [], [], []
    for start, end in zip(data.points, data.points[1:]):
        part = await request_path(client, Directions(points=[start, end], travel_mode=data.travel_mode))
        line = part.route.geometry.coordinates
        if coordinates and math.dist(coordinates[-1], line[0]) > 0.0000015:
            raise HTTPException(422, "Участки пути не стыкуются. Уточните положение промежуточной остановки.")
        coordinates.extend(line[1:] if coordinates else line)
        waypoints.extend(part.waypoints[1:] if waypoints else part.waypoints)
        legs.extend(part.route.legs)
    path = RoadPath(distance=sum(leg.distance for leg in legs), duration=sum(leg.duration for leg in legs),
                    legs=legs, geometry=Line(type="LineString", coordinates=coordinates))
    return Result(route=path, waypoints=waypoints)


async def directions(data: Directions) -> Result:
    try:
        async with asyncio.timeout(18), httpx.AsyncClient(timeout=15, trust_env=False) as client:
            return await request_path(client, data)
    except (TimeoutError, httpx.HTTPError, ValueError, TypeError, KeyError, IndexError) as exc:
        raise HTTPException(503, "Расчёт пути временно недоступен. Попробуйте позже.") from exc


class Suggestion(BaseModel):
    order: list[int]
    duration: Distance


async def optimize(data: Directions) -> Suggestion:
    if len(data.points) < 4:
        raise HTTPException(422, "Нужны хотя бы две промежуточные остановки.")
    try:
        async with asyncio.timeout(18), httpx.AsyncClient(timeout=15, trust_env=False) as client:
            response = await client.post(f"{ROUTING_URL}/optimized_route", json={
                "locations": locations(data), "costing": data.travel_mode, "directions_type": "none",
            })
            if response.status_code in (400, 404, 422):
                raise HTTPException(422, "Не удалось подобрать порядок. Попробуйте сократить маршрут.")
            response.raise_for_status()
            order = [item["original_index"] for item in response.json()["trip"]["locations"]]
            last = len(data.points) - 1
            if (any(type(i) is not int for i in order) or sorted(order) != list(range(last + 1))
                    or order[0] != 0 or order[-1] != last):
                raise ValueError("Invalid order")
            points = [data.points[i] for i in order]
            if any(a == b for a, b in zip(points, points[1:])):
                raise HTTPException(422, "Не удалось переставить повторяющиеся остановки.")
            # Use the same routing settings and road checks as the planner.
            result = await request_path(client, Directions(points=points, travel_mode=data.travel_mode))
            return Suggestion(order=order, duration=result.route.duration)
    except (TimeoutError, httpx.HTTPError, ValueError, TypeError, KeyError, IndexError) as exc:
        raise HTTPException(503, "Оптимизация временно недоступна. Попробуйте позже.") from exc


VisitMinutes = Annotated[int, Field(ge=0, le=1440)]


class PlaceStop(Input):
    attraction_id: int = Field(gt=0)
    visit_minutes: VisitMinutes | None = None
    notes: str | None = Field(None, max_length=1000)


class Pin(Point):
    name: Name
    source: Literal["geolocation"] | None = None
    visit_minutes: VisitMinutes | None = None


class Plan(Input):
    name: Name
    travel_mode: Mode
    stops: list[PlaceStop | Pin] = Field(min_length=2, max_length=MAX_STOPS)


class SavedPlan(Plan):
    id: int
    model_config = ConfigDict(from_attributes=True)


class Publication(Plan):
    description: str = Field(min_length=5, max_length=5000)
    difficulty: str = Field(min_length=1, max_length=50)
    duration_hours: float | None = Field(None, gt=0, le=1000)
    stops: list[PlaceStop] = Field(min_length=2, max_length=MAX_STOPS)


def destination(stop: Attraction | Pin, mode: Mode) -> Point:
    if isinstance(stop, Attraction):
        if mode == "auto" and stop.parking_latitude is not None:
            return Point(latitude=stop.parking_latitude, longitude=stop.parking_longitude)
        if mode == "pedestrian" and stop.trailhead_latitude is not None:
            return Point(latitude=stop.trailhead_latitude, longitude=stop.trailhead_longitude)
    return Point(latitude=stop.latitude, longitude=stop.longitude)


def validate_stops(db: Session, plan: Plan):
    ids = {s.attraction_id for s in plan.stops if isinstance(s, PlaceStop)}
    places = {p.id: p for p in db.scalars(select(Attraction).where(
        Attraction.id.in_(ids), Attraction.is_active.is_(True)
    ).order_by(Attraction.id).with_for_update())}
    if len(places) != len(ids):
        raise HTTPException(422, "Одна из остановок больше не доступна в каталоге.")
    try:
        stops = [places[s.attraction_id] if isinstance(s, PlaceStop) else s for s in plan.stops]
        Directions(travel_mode=plan.travel_mode, points=[
            destination(p, plan.travel_mode) for p in stops
        ])
    except ValidationError as exc:
        raise HTTPException(422, "Проверьте координаты и уберите совпадающие соседние остановки.") from exc
    return stops


def owned(db: Session, user: dict, route_id: int, *, lock=False):
    stmt = select(PersonalRoute).where(PersonalRoute.id == route_id, PersonalRoute.user_id == user["id"])
    item = db.scalar(stmt.with_for_update() if lock else stmt)
    if item is None:
        raise HTTPException(404, "Маршрут не найден")
    return item


def save(db: Session, item: PersonalRoute, data: Plan):
    validate_stops(db, data)
    item.name = data.name
    item.travel_mode = data.travel_mode
    item.stops = [stop.model_dump() for stop in data.stops]
    db.add(item)
    db.commit()
    return item


def publish(db: Session, item: TouristRoute, data: Publication):
    places = validate_stops(db, data)
    item.name, item.travel_mode = data.name, data.travel_mode
    item.description, item.difficulty = data.description, data.difficulty
    item.duration_hours = data.duration_hours
    item.start_point, item.end_point = places[0].name, places[-1].name
    if item.id is not None:
        item.stops.clear()
        db.flush()  # release unique positions before inserting reordered stops
    item.stops = [RouteStop(attraction_id=s.attraction_id, position=i, notes=s.notes, visit_minutes=s.visit_minutes)
                  for i, s in enumerate(data.stops, 1)]
    db.add(item)
    db.commit()
    return {"id": item.id}


def router(authenticate, require_admin):
    api = APIRouter(tags=["Планирование поездки"])
    api.add_api_route("/directions", directions, methods=["POST"], response_model=Result)
    api.add_api_route("/directions/optimize", optimize, methods=["POST"], response_model=Suggestion)

    @api.get("/my-routes", response_model=list[SavedPlan])
    def mine(user=Depends(authenticate), db: Session = Depends(get_db)):
        return db.scalars(select(PersonalRoute).where(
            PersonalRoute.user_id == user["id"]).order_by(PersonalRoute.id.desc())).all()

    @api.get("/my-routes/{route_id}", response_model=SavedPlan)
    def detail(route_id: int, user=Depends(authenticate), db: Session = Depends(get_db)):
        return owned(db, user, route_id)

    @api.post("/my-routes", status_code=201, response_model=SavedPlan)
    def create(data: Plan, user=Depends(authenticate), db: Session = Depends(get_db)):
        return save(db, PersonalRoute(user_id=user["id"]), data)

    @api.patch("/my-routes/{route_id}", response_model=SavedPlan)
    def update(route_id: int, data: Plan, user=Depends(authenticate), db: Session = Depends(get_db)):
        return save(db, owned(db, user, route_id, lock=True), data)

    @api.delete("/my-routes/{route_id}", status_code=204)
    def remove(route_id: int, user=Depends(authenticate), db: Session = Depends(get_db)):
        db.delete(owned(db, user, route_id, lock=True))
        db.commit()

    @api.post("/admin/routes", status_code=201)
    def add_route(data: Publication, admin=Depends(require_admin), db: Session = Depends(get_db)):
        return publish(db, TouristRoute(slug="tour-" + uuid4().hex), data)

    @api.patch("/admin/routes/{route_id}")
    def edit_route(route_id: int, data: Publication, admin=Depends(require_admin), db: Session = Depends(get_db)):
        item = db.scalar(select(TouristRoute).where(
            TouristRoute.id == route_id, TouristRoute.is_active.is_(True)).with_for_update())
        if item is None:
            raise HTTPException(404, "Маршрут не найден")
        return publish(db, item, data)

    return api
