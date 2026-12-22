from datetime import datetime

import json
from datetime import date, timedelta, timezone
from pathlib import Path
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, HttpUrl, TypeAdapter, field_validator, model_validator

from app.media import is_upload


http_url = TypeAdapter(HttpUrl)


def photo_url(value: str) -> str:
    url = http_url.validate_python(value)
    if url.scheme != "https" or url.username or url.password:
        raise ValueError("Укажите HTTPS-ссылку без учётных данных")
    return value


Photo = Annotated[str, Field(max_length=500), AfterValidator(photo_url)]
Fact = Annotated[str, Field(min_length=2, max_length=500)]


class WriteModel(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


class CategoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    slug: str
    description: str | None = None


class RegionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    region_type: str
    map_key: str | None = None
    parent_id: int | None = None
    description: str | None = None


CATALOG = json.loads((Path(__file__).resolve().parents[1] / "data/catalog.json").read_text("utf-8"))
LEGACY_PHOTOS = {
    "toratau": "/toratau-hero.png",
    "yuraktau": "/places/yuraktau.jpg",
    "lake-bannoe": "/places/lake-bannoe.jpg",
    "shulgan-tash": "/places/shulgan-tash.jpg",
}


PHOTO_BY_URL = {
    photo["url"]: photo
    for row in CATALOG.values() if "photo" in row
    for photo in (row["photo"], *row.get("gallery", []))
}


class PhotoCredit(BaseModel):
    caption: str | None = None
    url: str
    source: str
    author: str
    license: str
    license_url: str


class VisitInfo(WriteModel, extra="forbid"):
    difficulty: Literal["easy", "moderate", "hard"] | None = None
    children: Literal["yes", "no", "limited"] | None = None
    pets: Literal["yes", "no", "limited"] | None = None
    mobility: Literal["yes", "no", "limited"] | None = None
    equipment: str | None = Field(None, max_length=500)
    signal: str | None = Field(None, max_length=250)
    restrictions: str | None = Field(None, max_length=500)
    closed_months: list[Annotated[int, Field(strict=True, ge=1, le=12)]] = Field(default_factory=list, max_length=12)
    closed_days: list[Annotated[int, Field(strict=True, ge=0, le=6)]] = Field(default_factory=list, max_length=7)
    source: str | None = Field(None, max_length=1000)
    checked: str | None = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")

    @field_validator("source")
    @classmethod
    def check_source(cls, value):
        return photo_url(value) if value is not None else None

    @field_validator("checked")
    @classmethod
    def check_date(cls, value):
        if value is not None and date.fromisoformat(value) > datetime.now(timezone(timedelta(hours=5))).date():
            raise ValueError("Дата проверки не может быть в будущем")
        return value


class AttractionResponse(BaseModel):
    visit_info: VisitInfo | None = None
    photo_credit: PhotoCredit | None = None
    gallery_credits: list[PhotoCredit] = Field(default_factory=list)
    coordinate_source: str | None = None
    coordinate_note: str | None = None
    location_source: str | None = None

    @model_validator(mode="after")
    def with_cover(self):
        record = CATALOG.get(self.slug, {})
        if not self.image_url:
            self.image_url = self.photos[0] if self.photos else LEGACY_PHOTOS.get(self.slug)
        if self.image_url in PHOTO_BY_URL:
            self.photo_credit = PhotoCredit(**PHOTO_BY_URL[self.image_url])
        self.gallery_credits = [
            PhotoCredit(**PHOTO_BY_URL[url]) for url in dict.fromkeys(self.photos or [])
            if url != self.image_url and url in PHOTO_BY_URL
        ]
        if record.get("point") == [self.latitude, self.longitude]:
            self.coordinate_source = record["source"]
            self.coordinate_note = record.get("coordinate_note")
            self.location_source = record.get("location_source")
        return self

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    slug: str
    short_description: str
    description: str | None = None
    category_id: int
    region_id: int
    address: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    image_url: str | None = None
    photos: list[str] | None = None
    facts: list[str] | None = None
    is_active: bool = True
    opening_hours: str | None = None
    ticket_price: str | None = None
    phone: str | None = None
    website_url: str | None = None
    social_links: list[str] | None = None
    public_transport: str | None = None
    parking_info: str | None = None
    access_info: str | None = None
    duration_minutes: int | None = None
    parking_latitude: float | None = None
    parking_longitude: float | None = None
    trailhead_latitude: float | None = None
    trailhead_longitude: float | None = None
    best_season: str | None = None
    created_at: datetime

    category: CategoryResponse
    region: RegionResponse


class RouteStopResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    position: int
    notes: str | None = None
    travel_minutes_from_previous: int | None = None
    visit_minutes: int | None = None
    attraction: AttractionResponse


class RouteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    slug: str
    description: str
    duration_hours: float | None = None
    travel_mode: Literal["auto", "pedestrian"] = "auto"
    difficulty: str
    start_point: str | None = None
    end_point: str | None = None
    stops: list[RouteStopResponse] = Field(default_factory=list)


def admin_photo(value: str) -> str:
    return value if value in PHOTO_BY_URL or is_upload(value) else photo_url(value)


AdminPhoto = Annotated[str, Field(max_length=500), AfterValidator(admin_photo)]


class AttractionCreate(WriteModel):
    visit_info: VisitInfo | None = None
    parking_latitude: float | None = Field(None, ge=51.5, le=56.6)
    parking_longitude: float | None = Field(None, ge=53, le=60.01)
    trailhead_latitude: float | None = Field(None, ge=51.5, le=56.6)
    trailhead_longitude: float | None = Field(None, ge=53, le=60.01)

    @model_validator(mode="after")
    def paired_coordinates(self):
        for kind in ("parking", "trailhead"):
            lat, lon = f"{kind}_latitude", f"{kind}_longitude"
            if ((lat in self.model_fields_set) != (lon in self.model_fields_set)
                    or (getattr(self, lat) is None) != (getattr(self, lon) is None)):
                raise ValueError("Укажите или очистите обе координаты точки доступа")
        return self

    photos: list[AdminPhoto] | None = Field(None, max_length=8)
    facts: list[Fact] | None = Field(None, max_length=10)

    @field_validator("image_url", "website_url")
    @classmethod
    def check_link(cls, value, info):
        if value and not (info.field_name == "image_url" and (
            value in PHOTO_BY_URL or value in LEGACY_PHOTOS.values() or is_upload(value)
        )):
            http_url.validate_python(value)
        return value

    @field_validator("social_links")
    @classmethod
    def check_social_links(cls, links):
        for link in links or []:
            http_url.validate_python(link)
        return links

    name: str = Field(min_length=2, max_length=200)
    slug: str | None = Field(default=None, max_length=220)
    short_description: str = Field(min_length=5, max_length=500)
    description: str | None = None
    category_id: int = Field(gt=0)
    region_id: int = Field(gt=0)
    address: str | None = Field(default=None, max_length=300)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    image_url: str | None = Field(default=None, max_length=500)
    opening_hours: str | None = Field(default=None, max_length=200)
    ticket_price: str | None = Field(default=None, max_length=100)
    phone: str | None = Field(default=None, max_length=200)
    website_url: str | None = Field(default=None, max_length=1000)
    social_links: list[str] | None = None
    public_transport: str | None = Field(default=None, max_length=500)
    parking_info: str | None = Field(default=None, max_length=500)
    access_info: str | None = None
    duration_minutes: int | None = Field(default=None, gt=0)
    best_season: str | None = Field(default=None, max_length=150)


class CommentSubmissionCreate(WriteModel):
    attraction_id: int = Field(gt=0)
    content: str = Field(min_length=3, max_length=3000)
    rating: int = Field(ge=1, le=5)


class CommentSubmissionUpdate(WriteModel):
    content: str = Field(min_length=3, max_length=3000)
    rating: int = Field(ge=1, le=5)


class PlaceSuggestionCreate(WriteModel):
    photos: list[Photo] = Field(default_factory=list, max_length=8)
    extra_info: str | None = Field(None, max_length=1500)
    name: str = Field(min_length=2, max_length=200)
    content: str = Field(min_length=5, max_length=3000)
    category_id: int = Field(gt=0)
    region_id: int = Field(gt=0)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class SubmissionResponse(BaseModel):
    photos: list[str] | None = None
    extra_info: str | None = None
    model_config = ConfigDict(from_attributes=True)

    id: int
    kind: Literal["comment", "place_suggestion"]
    status: Literal["pending", "approved", "rejected"]
    user_id: int
    attraction_id: int | None = None
    name: str | None = None
    content: str
    category_id: int | None = None
    region_id: int | None = None
    latitude: float | None = None
    longitude: float | None = None
    admin_note: str | None = None
    moderated_by_user_id: int | None = None
    moderated_at: datetime | None = None
    rating: int | None = None
    created_at: datetime
    attraction: AttractionResponse | None = None


class PublicReviewResponse(BaseModel):
    id: int
    photos: list[str] = Field(default_factory=list)
    content: str
    rating: int | None = None
    created_at: datetime


class AttractionReviewSummary(BaseModel):
    total: int
    average_rating: float | None = None
    rating_count: int
    reviews: list[PublicReviewResponse] = Field(default_factory=list)


class SubmissionModeration(WriteModel):
    status: Literal["approved", "rejected"]
    admin_note: str | None = Field(default=None, max_length=500)
