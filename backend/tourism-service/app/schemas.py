from datetime import datetime

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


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
    description: str | None = None


class AttractionResponse(BaseModel):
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
    opening_hours: str | None = None
    ticket_price: str | None = None
    phone: str | None = None
    website_url: str | None = None
    social_links: list[str] | None = None
    public_transport: str | None = None
    parking_info: str | None = None
    access_info: str | None = None
    duration_minutes: int | None = None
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
    attraction: AttractionResponse


class RouteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    slug: str
    description: str
    duration_hours: float | None = None
    difficulty: str
    start_point: str | None = None
    end_point: str | None = None
    stops: list[RouteStopResponse] = []


class AttractionCreate(BaseModel):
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


class CommentSubmissionCreate(BaseModel):
    attraction_id: int = Field(gt=0)
    content: str = Field(min_length=3, max_length=3000)
    rating: int = Field(ge=1, le=5)


class CommentSubmissionUpdate(BaseModel):
    content: str = Field(min_length=3, max_length=3000)
    rating: int = Field(ge=1, le=5)


class PlaceSuggestionCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    content: str = Field(min_length=5, max_length=3000)
    category_id: int = Field(gt=0)
    region_id: int = Field(gt=0)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class SubmissionResponse(BaseModel):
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
    content: str
    rating: int | None = None
    created_at: datetime


class AttractionReviewSummary(BaseModel):
    average_rating: float | None = None
    rating_count: int
    reviews: list[PublicReviewResponse] = Field(default_factory=list)


class SubmissionModeration(BaseModel):
    status: Literal["approved", "rejected"]
    admin_note: str | None = Field(default=None, max_length=500)
