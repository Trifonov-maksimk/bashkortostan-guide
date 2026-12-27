from datetime import date, datetime, time

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    Index,
    JSON,
    SmallInteger,
    String,
    Text,
    Time,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    slug: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)

    attractions: Mapped[list["Attraction"]] = relationship(back_populates="category")


class Region(Base):
    __tablename__ = "regions"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(150), unique=True, nullable=False)
    region_type: Mapped[str] = mapped_column(String(50), default="район")
    description: Mapped[str | None] = mapped_column(Text)

    map_key: Mapped[str | None] = mapped_column(String(100), unique=True)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("regions.id"))
    attractions: Mapped[list["Attraction"]] = relationship(back_populates="region")


class Attraction(Base):
    __tablename__ = "attractions"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    slug: Mapped[str] = mapped_column(String(220), unique=True, nullable=False)
    short_description: Mapped[str] = mapped_column(String(500), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)

    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id"), nullable=False)
    region_id: Mapped[int] = mapped_column(ForeignKey("regions.id"), nullable=False)

    address: Mapped[str | None] = mapped_column(String(300))
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)

    photos: Mapped[list[str] | None] = mapped_column(JSON)
    facts: Mapped[list[str] | None] = mapped_column(JSON)
    image_url: Mapped[str | None] = mapped_column(String(500))
    opening_hours: Mapped[str | None] = mapped_column(String(200))
    ticket_price: Mapped[str | None] = mapped_column(String(100))
    phone: Mapped[str | None] = mapped_column(String(200))
    website_url: Mapped[str | None] = mapped_column(String(1000))
    social_links: Mapped[list[str] | None] = mapped_column(JSON)
    public_transport: Mapped[str | None] = mapped_column(String(500))
    parking_info: Mapped[str | None] = mapped_column(String(500))
    access_info: Mapped[str | None] = mapped_column(Text)
    duration_minutes: Mapped[int | None] = mapped_column(Integer)
    visit_info: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    parking_latitude: Mapped[float | None] = mapped_column(Float)
    parking_longitude: Mapped[float | None] = mapped_column(Float)
    trailhead_latitude: Mapped[float | None] = mapped_column(Float)
    trailhead_longitude: Mapped[float | None] = mapped_column(Float)
    best_season: Mapped[str | None] = mapped_column(String(150))

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    category: Mapped["Category"] = relationship(back_populates="attractions")
    region: Mapped["Region"] = relationship(back_populates="attractions")
    route_stops: Mapped[list["RouteStop"]] = relationship(back_populates="attraction")
    submissions: Mapped[list["CommunitySubmission"]] = relationship(
        back_populates="attraction"
    )


class CommunitySubmission(Base):
    __tablename__ = "community_submissions"

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    status: Mapped[str] = mapped_column(
        String(24), default="pending", nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    attraction_id: Mapped[int | None] = mapped_column(
        ForeignKey("attractions.id"), nullable=True
    )
    name: Mapped[str | None] = mapped_column(String(200))
    content: Mapped[str] = mapped_column(Text, nullable=False)
    category_id: Mapped[int | None] = mapped_column(ForeignKey("categories.id"))
    region_id: Mapped[int | None] = mapped_column(ForeignKey("regions.id"))
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    photos: Mapped[list[str] | None] = mapped_column(JSON)
    extra_info: Mapped[str | None] = mapped_column(Text)
    admin_note: Mapped[str | None] = mapped_column(String(500))
    moderated_by_user_id: Mapped[int | None] = mapped_column(Integer)
    moderated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rating: Mapped[int | None] = mapped_column(SmallInteger)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    attraction: Mapped["Attraction | None"] = relationship(back_populates="submissions")

    __table_args__ = (
        Index(
            "uq_community_review_user_attraction",
            "user_id",
            "attraction_id",
            unique=True,
            sqlite_where=text("kind = 'comment' AND rating IS NOT NULL"),
            postgresql_where=text("kind = 'comment' AND rating IS NOT NULL"),
        ),
    )


class Video(Base):
    __tablename__ = "videos"

    id: Mapped[int] = mapped_column(primary_key=True)
    vk_id: Mapped[str] = mapped_column(String(48), unique=True)
    title: Mapped[str] = mapped_column(String(180))
    original: Mapped[str] = mapped_column(String(100))
    player: Mapped[str] = mapped_column(String(512))
    cover: Mapped[str | None] = mapped_column(String(128))
    duration: Mapped[int | None] = mapped_column(Integer)
    attraction_id: Mapped[int | None] = mapped_column(ForeignKey("attractions.id"), index=True)
    region_id: Mapped[int | None] = mapped_column(ForeignKey("regions.id"))
    portrait: Mapped[bool] = mapped_column(Boolean)
    featured: Mapped[bool] = mapped_column(Boolean)
    preview: Mapped[bool] = mapped_column(Boolean)
    published: Mapped[bool] = mapped_column(Boolean)
    position: Mapped[int] = mapped_column(Integer)
    attraction: Mapped[Attraction | None] = relationship()
    region: Mapped[Region | None] = relationship()


class Facility(Base):
    __tablename__ = "facilities"

    id: Mapped[int] = mapped_column(primary_key=True)
    osm: Mapped[str | None] = mapped_column(String(48), unique=True)
    region_id: Mapped[int] = mapped_column(ForeignKey("regions.id"), index=True)
    kind: Mapped[str] = mapped_column(String(16), index=True)
    name: Mapped[str | None] = mapped_column(String(180))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    address: Mapped[str | None] = mapped_column(String(300))
    hours: Mapped[str | None] = mapped_column(String(250))
    paid: Mapped[bool | None] = mapped_column(Boolean)
    source: Mapped[str] = mapped_column(String(1000))
    observed: Mapped[date] = mapped_column(Date)
    active: Mapped[bool] = mapped_column(Boolean)


class Event(Base):
    __tablename__ = "events"

    id: Mapped[int] = mapped_column(primary_key=True)
    import_key: Mapped[str | None] = mapped_column(String(100), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(24))
    description: Mapped[str] = mapped_column(Text)
    venue: Mapped[str] = mapped_column(String(300))
    region_id: Mapped[int] = mapped_column(ForeignKey("regions.id"))
    attraction_id: Mapped[int | None] = mapped_column(ForeignKey("attractions.id"))
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date, index=True)
    start_time: Mapped[time | None] = mapped_column(Time)
    closed_days: Mapped[list[int]] = mapped_column(JSON)
    price: Mapped[str | None] = mapped_column(String(150))
    source: Mapped[str] = mapped_column(String(1000))
    checked: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(16))
    region: Mapped[Region] = relationship()
    attraction: Mapped[Attraction | None] = relationship()


class TouristRoute(Base):
    __tablename__ = "routes"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slug: Mapped[str] = mapped_column(String(220), unique=True, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)

    duration_hours: Mapped[float | None] = mapped_column(Float)
    travel_mode: Mapped[str] = mapped_column(String(12), default="auto", server_default="auto")
    difficulty: Mapped[str] = mapped_column(String(50), default="легкий")
    start_point: Mapped[str | None] = mapped_column(String(200))
    end_point: Mapped[str | None] = mapped_column(String(200))

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    stops: Mapped[list["RouteStop"]] = relationship(
        back_populates="route",
        cascade="all, delete-orphan",
        order_by="RouteStop.position",
    )


class RouteStop(Base):
    __tablename__ = "route_stops"

    id: Mapped[int] = mapped_column(primary_key=True)
    route_id: Mapped[int] = mapped_column(ForeignKey("routes.id"), nullable=False)
    attraction_id: Mapped[int] = mapped_column(ForeignKey("attractions.id"), nullable=False)

    position: Mapped[int] = mapped_column(Integer, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    travel_minutes_from_previous: Mapped[int | None] = mapped_column(Integer)
    visit_minutes: Mapped[int | None] = mapped_column(Integer)

    route: Mapped["TouristRoute"] = relationship(back_populates="stops")
    attraction: Mapped["Attraction"] = relationship(back_populates="route_stops")

    __table_args__ = (
        UniqueConstraint("route_id", "position", name="uq_route_stop_position"),
    )


class PersonalRoute(Base):
    __tablename__ = "personal_routes"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer, index=True)
    name: Mapped[str] = mapped_column(String(200))
    travel_mode: Mapped[str] = mapped_column(String(12))
    # Ordered catalogue references and user-defined map pins. No public route rows.
    stops: Mapped[list[dict]] = mapped_column(JSON)
    favorite: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    completed: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))


class Journey(Base):
    __tablename__ = "journeys"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(index=True)
    revision: Mapped[int] = mapped_column(default=1)
    plan: Mapped[dict] = mapped_column(JSON)


class JourneyProgress(Base):
    __tablename__ = "journey_progress"

    journey_id: Mapped[int] = mapped_column(ForeignKey("journeys.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    revision: Mapped[int] = mapped_column(Integer)
    state: Mapped[dict] = mapped_column(JSON)
    mutation: Mapped[str] = mapped_column(String(36))


class JourneyAccess(Base):
    __tablename__ = "journey_access"
    __table_args__ = (UniqueConstraint("journey_id", "user_id", name="uq_journey_member"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    journey_id: Mapped[int] = mapped_column(ForeignKey("journeys.id", ondelete="CASCADE"))
    user_id: Mapped[int | None] = mapped_column(Integer, index=True)
    role: Mapped[str] = mapped_column(String(12))
    alias: Mapped[str | None] = mapped_column(String(60))
    token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    expires: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class TravelProfile(Base):
    __tablename__ = "travel_profiles"

    user_id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    slug: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(60))
    about: Mapped[str] = mapped_column(String(500))
    public: Mapped[bool] = mapped_column(Boolean, default=False)


class Subscription(Base):
    __tablename__ = "travel_subscriptions"

    follower_id: Mapped[int] = mapped_column(primary_key=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("travel_profiles.user_id", ondelete="CASCADE"), primary_key=True)


class Story(Base):
    __tablename__ = "travel_stories"

    id: Mapped[int] = mapped_column(primary_key=True)
    visit_id: Mapped[int] = mapped_column(ForeignKey("travel_visits.id", ondelete="CASCADE"), unique=True)
    body: Mapped[str] = mapped_column(Text)
    hidden: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Notice(Base):
    __tablename__ = "notices"
    __table_args__ = (Index("ix_notices_user_read", "user_id", "seen", "id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer)
    category: Mapped[str] = mapped_column(String(24))
    message: Mapped[str] = mapped_column(Text)
    link: Mapped[str] = mapped_column(String(300))
    seen: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class NoticeSettings(Base):
    __tablename__ = "notice_settings"
    user_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    follows: Mapped[bool] = mapped_column(Boolean)
    stories: Mapped[bool] = mapped_column(Boolean)
    journeys: Mapped[bool] = mapped_column(Boolean)
    moderation: Mapped[bool] = mapped_column(Boolean)


class Feedback(Base):
    __tablename__ = "feedback"
    __table_args__ = (
        Index("uq_feedback_open", "user_id", "kind", "target", "field", unique=True,
              postgresql_where=text("status = 'pending'"), sqlite_where=text("status = 'pending'")),
        Index("ix_feedback_status", "status", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(16))
    target: Mapped[int] = mapped_column(Integer)
    field: Mapped[str] = mapped_column(String(32))
    baseline: Mapped[dict] = mapped_column(JSON)
    proposed: Mapped[str] = mapped_column(Text)
    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16), default="pending")
    note: Mapped[str | None] = mapped_column(String(500))
    moderator: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PlaceMark(Base):
    __tablename__ = "place_marks"

    user_id: Mapped[int] = mapped_column(primary_key=True)
    attraction_id: Mapped[int] = mapped_column(ForeignKey("attractions.id"), primary_key=True)
    favorite: Mapped[bool] = mapped_column(Boolean, default=False)
    wanted: Mapped[bool] = mapped_column(Boolean, default=False)


class RouteMark(Base):
    __tablename__ = "route_marks"

    user_id: Mapped[int] = mapped_column(primary_key=True)
    route_id: Mapped[int] = mapped_column(ForeignKey("routes.id"), primary_key=True)
    favorite: Mapped[bool] = mapped_column(Boolean, default=False)
    completed: Mapped[bool] = mapped_column(Boolean, default=False)


class Visit(Base):
    __tablename__ = "travel_visits"
    __table_args__ = (UniqueConstraint("user_id", "attraction_id", "visited_on", name="uq_visit_day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer)
    attraction_id: Mapped[int] = mapped_column(ForeignKey("attractions.id"))
    visited_on: Mapped[date] = mapped_column(Date)
    rating: Mapped[int | None] = mapped_column(SmallInteger)
    notes: Mapped[str] = mapped_column(Text)
    photos: Mapped[list[str]] = mapped_column(JSON, default=list)
    attraction: Mapped[Attraction] = relationship()
