import os
import logging
from typing import Literal
import re
import unicodedata
from datetime import datetime, timezone

import httpx
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import case, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload
from starlette.concurrency import run_in_threadpool

from app.database import get_db
from app import community, events, facilities, itineraries, journeys, media, review_photos, traveler, videos, weather
from app import feedback, notices
from app.models import Attraction, Category, CommunitySubmission, RouteStop, Region, TouristRoute
from app.schemas import (
    LEGACY_PHOTOS,
    AttractionCreate,
    AttractionResponse,
    CategoryResponse,
    CommentSubmissionCreate,
    CommentSubmissionUpdate,
    AttractionReviewSummary,
    PlaceSuggestionCreate,
    PublicReviewResponse,
    RegionResponse,
    RouteResponse,
    SubmissionModeration,
    SubmissionResponse,
)


app = FastAPI(
    title="Bashkortostan Tourism Service",
    description=(
        "Микросервис туристического путеводителя по Республике Башкортостан. "
        "Предоставляет каталог достопримечательностей и туристических маршрутов."
    ),
    version="1.0.0",
)

app.include_router(weather.router)

FRONTEND_ORIGINS = [
    origin.strip()
    for origin in (
        os.getenv("FRONTEND_ORIGINS")
        or "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if origin.strip()
]
USER_SERVICE_URL = os.getenv("USER_SERVICE_URL", "http://user-service:8000").rstrip("/")

app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)


async def get_authenticated_user(request: Request) -> dict:
    session_token = request.cookies.get("bashkortostan_session")
    if not session_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Требуется авторизация",
        )

    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            response = await client.get(
                f"{USER_SERVICE_URL}/users/me",
                cookies={"bashkortostan_session": session_token},
            )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Сервис пользователей временно недоступен",
        ) from exc

    if response.status_code == status.HTTP_401_UNAUTHORIZED:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Требуется авторизация",
        )
    if response.status_code != status.HTTP_200_OK:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Не удалось проверить пользователя",
        )
    try:
        profile = response.json()
        if isinstance(profile, dict) and type(profile.get("id")) is int and type(profile.get("is_admin")) is bool:
            return profile
    except ValueError:
        pass
    logging.getLogger(__name__).warning("Invalid response from User Service")
    raise HTTPException(503, "Не удалось проверить пользователя")


async def require_admin(user: dict = Depends(get_authenticated_user)) -> dict:
    if not user.get("is_admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Доступ только для администратора",
        )
    return user


app.include_router(itineraries.router(get_authenticated_user, require_admin))


@app.post("/admin/photos", status_code=201, tags=["Администрирование"], openapi_extra={
    "requestBody": {"required": True, "content": {
        mime: {"schema": {"type": "string", "format": "binary"}} for mime in media.FORMATS
    }},
})
async def upload_photo(request: Request, admin: dict = Depends(require_admin)):
    check_origin(request)
    content, image_format = await media.read_photo(request)
    url = await run_in_threadpool(media.store_photo, content, image_format)
    return {"url": url}


def check_origin(request: Request):
    origin = request.headers.get("origin")
    if origin and origin not in FRONTEND_ORIGINS:
        raise HTTPException(403, "Недопустимый источник запроса")


app.include_router(traveler.router(get_authenticated_user, check_origin))
app.include_router(community.router(get_authenticated_user, check_origin))
app.include_router(notices.router(get_authenticated_user, check_origin))
app.include_router(feedback.router(get_authenticated_user, require_admin, check_origin))
app.include_router(events.router(require_admin, check_origin))
app.include_router(facilities.router(require_admin, check_origin))
app.include_router(videos.router(require_admin, check_origin))
app.include_router(journeys.router(get_authenticated_user, check_origin))
app.add_api_route(media.PREFIX + "{filename}", media.serve_photo, methods=["GET", "HEAD"], tags=["Фотографии"])


def make_slug(value: str) -> str:
    value = value.strip().lower()
    replacements = {
        "ж": "zh", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh",
        "щ": "sch", "ю": "yu", "я": "ya", "ё": "yo",
    }
    for source, target in replacements.items():
        value = value.replace(source, target)
    value = value.translate(str.maketrans({
        "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e",
        "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
        "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t",
        "у": "u", "ф": "f", "ь": "", "ъ": "", "ы": "y", "э": "e",
    }))
    value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", value).strip("-")[:220] or "new-place"

@app.get("/", tags=["Общая информация"])
def root():
    return {
        "service": "Tourism Service",
        "project": "Bashkortostan Guide",
        "version": "1.0.0",
        "status": "running",
    }


@app.get("/health", tags=["Проверка состояния"])
def health():
    return {"status": "healthy", "service": "tourism-service"}


@app.get("/health/database", tags=["Проверка состояния"])
def database_health(db: Session = Depends(get_db)):
    try:
        db.execute(select(1))
        return {"status": "healthy", "database": "connected"}
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Database connection failed",
        ) from exc


@app.get(
    "/categories",
    response_model=list[CategoryResponse],
    tags=["Категории"],
)
def get_categories(db: Session = Depends(get_db)):
    return db.scalars(select(Category).order_by(Category.name)).all()


@app.get(
    "/regions",
    response_model=list[RegionResponse],
    tags=["Регионы"],
)
def get_regions(db: Session = Depends(get_db)):
    return db.scalars(select(Region).order_by(Region.name)).all()


@app.get(
    "/attractions",
    response_model=list[AttractionResponse],
    tags=["Достопримечательности"],
)
def get_attractions(
    season: str | None = Query(None, min_length=1, max_length=150),
    sort: Literal["name", "newest", "duration", "photos"] = "name",
    q: str | None = Query(default=None, max_length=200, description="Поиск по названию и описанию"),
    category_id: int | None = Query(default=None, gt=0),
    region_id: int | None = Query(default=None, gt=0),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    statement = (
        select(Attraction)
        .options(
            joinedload(Attraction.category),
            joinedload(Attraction.region),
        )
        .where(Attraction.is_active.is_(True))
    )

    if q:
        search = f"%{q.strip()}%"
        statement = statement.where(
            or_(
                Attraction.name.ilike(search),
                Attraction.short_description.ilike(search),
                Attraction.description.ilike(search),
                Attraction.region.has(Region.name.ilike(search)),
            )
        )

    if category_id is not None:
        statement = statement.where(Attraction.category_id == category_id)

    if region_id is not None:
        children = select(Region.id).where(Region.parent_id == region_id)
        statement = statement.where(or_(Attraction.region_id == region_id, Attraction.region_id.in_(children)))

    if season:
        statement = statement.where(Attraction.best_season == season)
    ordering = {
        "name": Attraction.name,
        "photos": case(
            (or_(Attraction.image_url.is_not(None), Attraction.slug.in_(tuple(LEGACY_PHOTOS))), 0),
            else_=1,
        ),
        "newest": Attraction.created_at.desc(),
        "duration": Attraction.duration_minutes.asc().nulls_last(),
    }
    if sort == "photos":
        statement = statement.order_by(ordering[sort], Attraction.name, Attraction.id)
    else:
        statement = statement.order_by(ordering[sort], Attraction.id)
    statement = statement.limit(limit).offset(offset)

    return db.scalars(statement).unique().all()


@app.get(
    "/admin/attractions",
    response_model=list[AttractionResponse],
    tags=["Администрирование"],
)
def get_attractions_for_admin(
    limit: int = Query(default=100, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    admin: dict = Depends(require_admin),
):
    statement = (
        select(Attraction)
        .options(
            joinedload(Attraction.category),
            joinedload(Attraction.region),
        )
        .order_by(Attraction.name, Attraction.id)
        .limit(limit)
        .offset(offset)
    )
    return db.scalars(statement).unique().all()


@app.get(
    "/attractions/{attraction_id}",
    response_model=AttractionResponse,
    tags=["Достопримечательности"],
)
def get_attraction(
    attraction_id: int,
    db: Session = Depends(get_db),
):
    statement = (
        select(Attraction)
        .options(
            joinedload(Attraction.category),
            joinedload(Attraction.region),
        )
        .where(
            Attraction.id == attraction_id,
            Attraction.is_active.is_(True),
        )
    )

    attraction = db.scalars(statement).unique().first()

    if attraction is None:
        raise HTTPException(status_code=404, detail="Достопримечательность не найдена")

    return attraction


@app.get(
    "/attractions/by-slug/{slug}",
    response_model=AttractionResponse,
    tags=["Достопримечательности"],
)
def get_attraction_by_slug(
    slug: str,
    db: Session = Depends(get_db),
):
    statement = (
        select(Attraction)
        .options(
            joinedload(Attraction.category),
            joinedload(Attraction.region),
        )
        .where(
            Attraction.slug == slug,
            Attraction.is_active.is_(True),
        )
    )

    attraction = db.scalars(statement).unique().first()

    if attraction is None:
        raise HTTPException(status_code=404, detail="Достопримечательность не найдена")

    return attraction


@app.get(
    "/attractions/{attraction_id}/reviews",
    response_model=AttractionReviewSummary,
    tags=["Отзывы и оценки"],
)
def get_attraction_reviews(
    attraction_id: int,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    attraction = db.scalar(
        select(Attraction.id).where(
            Attraction.id == attraction_id,
            Attraction.is_active.is_(True),
        )
    )
    if attraction is None:
        raise HTTPException(status_code=404, detail="Место не найдено")

    total, average_rating, rating_count = db.execute(
        select(
            func.count(CommunitySubmission.id),
            func.avg(CommunitySubmission.rating),
            func.count(CommunitySubmission.rating),
        ).where(
            CommunitySubmission.kind == "comment",
            CommunitySubmission.status == "approved",
            CommunitySubmission.attraction_id == attraction_id,
        )
    ).one()
    reviews = db.scalars(
        select(CommunitySubmission)
        .where(
            CommunitySubmission.kind == "comment",
            CommunitySubmission.status == "approved",
            CommunitySubmission.attraction_id == attraction_id,
        )
        .order_by(CommunitySubmission.created_at.desc(), CommunitySubmission.id.desc())
        .limit(limit).offset(offset)
    ).all()
    return AttractionReviewSummary(
        total=total,
        average_rating=round(float(average_rating), 1) if average_rating is not None else None,
        rating_count=rating_count,
        reviews=[
            PublicReviewResponse(
                id=review.id,
                photos=review.photos or [],
                content=review.content,
                rating=review.rating,
                created_at=review.created_at,
            )
            for review in reviews
        ],
    )


@app.post(
    "/admin/attractions",
    response_model=AttractionResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Администрирование"],
)
def create_attraction(
    payload: AttractionCreate,
    db: Session = Depends(get_db),
    admin: dict = Depends(require_admin),
):
    if db.get(Category, payload.category_id) is None:
        raise HTTPException(status_code=422, detail="Выбрана неизвестная категория")
    if db.get(Region, payload.region_id) is None:
        raise HTTPException(status_code=422, detail="Выбран неизвестный район")

    slug = (payload.slug or make_slug(payload.name)).strip().lower()
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug):
        raise HTTPException(status_code=422, detail="Slug должен быть в формате латиницы")
    if db.scalar(select(Attraction.id).where(Attraction.slug == slug)) is not None:
        raise HTTPException(status_code=409, detail="Место с таким адресом уже существует")

    attraction = Attraction(**payload.model_dump(exclude={"slug"}), slug=slug)
    if not attraction.image_url and attraction.photos:
        attraction.image_url = attraction.photos[0]
    db.add(attraction)
    db.commit()
    return db.scalars(
        select(Attraction)
        .options(joinedload(Attraction.category), joinedload(Attraction.region))
        .where(Attraction.id == attraction.id)
    ).unique().one()


@app.patch(
    "/admin/attractions/{attraction_id}",
    response_model=AttractionResponse,
    tags=["Администрирование"],
)
def update_attraction(
    attraction_id: int,
    payload: AttractionCreate,
    db: Session = Depends(get_db),
    admin: dict = Depends(require_admin),
):
    attraction = db.get(Attraction, attraction_id)
    if attraction is None:
        raise HTTPException(status_code=404, detail="Место не найдено")
    if db.get(Category, payload.category_id) is None:
        raise HTTPException(status_code=422, detail="Выбрана неизвестная категория")
    if db.get(Region, payload.region_id) is None:
        raise HTTPException(status_code=422, detail="Выбран неизвестный район")

    slug = (payload.slug or make_slug(payload.name)).strip().lower()
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug):
        raise HTTPException(status_code=422, detail="Slug должен быть в формате латиницы")
    duplicate = db.scalar(
        select(Attraction.id).where(
            Attraction.slug == slug,
            Attraction.id != attraction_id,
        )
    )
    if duplicate is not None:
        raise HTTPException(status_code=409, detail="Место с таким адресом уже существует")

    for field, value in payload.model_dump(exclude={"slug"}, exclude_unset=True).items():
        setattr(attraction, field, value)
    attraction.slug = slug
    if not attraction.image_url and attraction.photos:
        attraction.image_url = attraction.photos[0]
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Не удалось сохранить изменения места") from exc

    return db.scalars(
        select(Attraction)
        .options(joinedload(Attraction.category), joinedload(Attraction.region))
        .where(Attraction.id == attraction_id)
    ).unique().one()


@app.delete("/admin/attractions/{attraction_id}", status_code=204)
def archive_attraction(
    attraction_id: int,
    db: Session = Depends(get_db),
    admin: dict = Depends(require_admin),
):
    attraction = db.get(Attraction, attraction_id)
    if attraction is None:
        raise HTTPException(404, "Место не найдено")
    if db.scalar(select(RouteStop.id).join(TouristRoute).where(
        RouteStop.attraction_id == attraction_id, TouristRoute.is_active.is_(True)
    )):
        raise HTTPException(409, "Сначала уберите место из активных маршрутов")
    attraction.is_active = False
    db.commit()
    return Response(status_code=204)


@app.post("/admin/attractions/{attraction_id}/restore", response_model=AttractionResponse)
def restore_attraction(
    attraction_id: int,
    db: Session = Depends(get_db),
    admin: dict = Depends(require_admin),
):
    attraction = db.get(Attraction, attraction_id)
    if attraction is None:
        raise HTTPException(404, "Место не найдено")
    attraction.is_active = True
    db.commit()
    return attraction


@app.post(
    "/submissions/comments",
    response_model=SubmissionResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Предложения пользователей"],
)
def submit_comment(
    payload: CommentSubmissionCreate,
    db: Session = Depends(get_db),
    user: dict = Depends(get_authenticated_user),
):
    return create_review(payload, db, user)


@app.post("/submissions/comments/with-photos", response_model=SubmissionResponse, status_code=201)
async def submit_comment_with_photos(
    request: Request, db: Session = Depends(get_db), user: dict = Depends(get_authenticated_user),
):
    check_origin(request)
    async with review_photos.read_form(request, CommentSubmissionCreate) as (payload, attachments):
        return await run_in_threadpool(create_review, payload, db, user, attachments)


def create_review(
    payload: CommentSubmissionCreate, db: Session, user: dict,
    attachments: review_photos.Attachments | None = None,
):
    attraction = db.scalar(
        select(Attraction).where(
            Attraction.id == payload.attraction_id,
            Attraction.is_active.is_(True),
        )
    )
    if attraction is None:
        raise HTTPException(status_code=404, detail="Место не найдено")

    existing_review = db.scalar(
        select(CommunitySubmission.id).where(
            CommunitySubmission.kind == "comment",
            CommunitySubmission.user_id == user["id"],
            CommunitySubmission.attraction_id == attraction.id,
        )
    )
    if existing_review is not None:
        raise HTTPException(status_code=409, detail="Вы уже оставляли отзыв к этому месту. Откройте его, чтобы изменить.")

    submission = CommunitySubmission(
        kind="comment",
        user_id=user["id"],
        attraction_id=attraction.id,
        content=payload.content.strip(),
        rating=payload.rating,
    )
    db.add(submission)
    try:
        if attachments:
            db.flush()
            attachments.save(submission)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Вы уже оставили оценку этому месту") from exc
    db.refresh(submission)
    return submission


@app.get(
    "/submissions/comments/mine/{attraction_id}",
    response_model=SubmissionResponse | None,
    tags=["Предложения пользователей"],
)
def get_my_attraction_review(
    attraction_id: int,
    db: Session = Depends(get_db),
    user: dict = Depends(get_authenticated_user),
):
    return db.scalar(
        select(CommunitySubmission)
        .where(
            CommunitySubmission.kind == "comment",
            CommunitySubmission.user_id == user["id"],
            CommunitySubmission.attraction_id == attraction_id,
        )
        .order_by(CommunitySubmission.created_at.desc(), CommunitySubmission.id.desc())
    )


@app.patch(
    "/submissions/comments/{submission_id}",
    response_model=SubmissionResponse,
    tags=["Предложения пользователей"],
)
def update_my_review(
    submission_id: int,
    payload: CommentSubmissionUpdate,
    db: Session = Depends(get_db),
    user: dict = Depends(get_authenticated_user),
):
    return edit_review(submission_id, payload, db, user)


@app.patch("/submissions/comments/{submission_id}/with-photos", response_model=SubmissionResponse)
async def update_comment_with_photos(
    submission_id: int, request: Request, db: Session = Depends(get_db), user: dict = Depends(get_authenticated_user),
):
    check_origin(request)
    async with review_photos.read_form(request, CommentSubmissionUpdate) as (payload, attachments):
        return await run_in_threadpool(edit_review, submission_id, payload, db, user, attachments)


def edit_review(
    submission_id: int, payload: CommentSubmissionUpdate, db: Session, user: dict,
    attachments: review_photos.Attachments | None = None,
):
    submission = db.scalar(
        select(CommunitySubmission).with_for_update().where(
            CommunitySubmission.id == submission_id,
            CommunitySubmission.kind == "comment",
            CommunitySubmission.user_id == user["id"],
        )
    )
    if submission is None:
        raise HTTPException(status_code=404, detail="Отзыв не найден")

    previous = set(submission.photos or [])
    if attachments:
        attachments.save(submission)
    removed = previous.difference(submission.photos or [])
    submission.content = payload.content.strip()
    submission.rating = payload.rating
    submission.status = "pending"
    submission.admin_note = None
    submission.moderated_by_user_id = None
    submission.moderated_at = None
    db.commit()
    review_photos.remove_unused(submission_id, removed)
    db.refresh(submission)
    return submission


@app.delete(
    "/submissions/comments/{submission_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    tags=["Предложения пользователей"],
)
def delete_my_review(
    submission_id: int,
    db: Session = Depends(get_db),
    user: dict = Depends(get_authenticated_user),
):
    submission = db.scalar(
        select(CommunitySubmission).with_for_update().where(
            CommunitySubmission.id == submission_id,
            CommunitySubmission.kind == "comment",
            CommunitySubmission.user_id == user["id"],
        )
    )
    if submission is None:
        raise HTTPException(status_code=404, detail="Отзыв не найден")
    removed = set(submission.photos or [])
    db.delete(submission)
    db.commit()
    review_photos.remove_unused(submission_id, removed)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/media/reviews/{submission_id}/{filename}", tags=["Фотографии"])
async def review_image(submission_id: int, filename: str, request: Request, db: Session = Depends(get_db)):
    review = await run_in_threadpool(db.get, CommunitySubmission, submission_id)
    if review and review.status != "approved":
        user = await get_authenticated_user(request)
        if review.user_id != user["id"] and not user["is_admin"]:
            raise HTTPException(404, "Фотография не найдена")
    return review_photos.serve(review, filename)


@app.post(
    "/submissions/places",
    response_model=SubmissionResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Предложения пользователей"],
)
def submit_place_suggestion(
    payload: PlaceSuggestionCreate,
    db: Session = Depends(get_db),
    user: dict = Depends(get_authenticated_user),
):
    if db.get(Category, payload.category_id) is None:
        raise HTTPException(status_code=422, detail="Выбрана неизвестная категория")
    if db.get(Region, payload.region_id) is None:
        raise HTTPException(status_code=422, detail="Выбран неизвестный район")

    submission = CommunitySubmission(
        kind="place_suggestion",
        photos=payload.photos,
        extra_info=payload.extra_info,
        user_id=user["id"],
        name=payload.name.strip(),
        content=payload.content.strip(),
        category_id=payload.category_id,
        region_id=payload.region_id,
        latitude=payload.latitude,
        longitude=payload.longitude,
    )
    db.add(submission)
    db.commit()
    db.refresh(submission)
    return submission


@app.get(
    "/submissions/mine",
    response_model=list[SubmissionResponse],
    tags=["Предложения пользователей"],
)
def get_my_submissions(
    db: Session = Depends(get_db),
    user: dict = Depends(get_authenticated_user),
):
    statement = (
        select(CommunitySubmission)
        .options(
            joinedload(CommunitySubmission.attraction)
            .joinedload(Attraction.category),
            joinedload(CommunitySubmission.attraction)
            .joinedload(Attraction.region),
        )
        .where(CommunitySubmission.user_id == user["id"])
        .order_by(CommunitySubmission.created_at.desc())
    )
    return db.scalars(statement).unique().all()


@app.get(
    "/admin/submissions",
    response_model=list[SubmissionResponse],
    tags=["Администрирование"],
)
def get_submissions(
    kind: str | None = Query(default=None, pattern="^(comment|place_suggestion)$"),
    submission_status: str = Query(default="pending", alias="status", pattern="^(pending|approved|rejected|all)$"),
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    admin: dict = Depends(require_admin),
):
    statement = select(CommunitySubmission).options(
        joinedload(CommunitySubmission.attraction)
        .joinedload(Attraction.category),
        joinedload(CommunitySubmission.attraction)
        .joinedload(Attraction.region),
    )
    if kind:
        statement = statement.where(CommunitySubmission.kind == kind)
    if submission_status != "all":
        statement = statement.where(CommunitySubmission.status == submission_status)
    statement = statement.order_by(CommunitySubmission.created_at.desc(), CommunitySubmission.id.desc())
    return db.scalars(statement.limit(limit).offset(offset)).unique().all()


@app.get(
    "/admin/submissions/by-user/{user_id}",
    response_model=list[SubmissionResponse],
    tags=["Администрирование"],
)
def get_user_submissions_for_admin(
    user_id: int,
    kind: str = Query(default="comment", pattern="^(comment|place_suggestion|all)$"),
    submission_status: str = Query(default="all", alias="status", pattern="^(pending|approved|rejected|all)$"),
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    admin: dict = Depends(require_admin),
):
    statement = select(CommunitySubmission).options(
        joinedload(CommunitySubmission.attraction)
        .joinedload(Attraction.category),
        joinedload(CommunitySubmission.attraction)
        .joinedload(Attraction.region),
    ).where(CommunitySubmission.user_id == user_id)
    if kind != "all":
        statement = statement.where(CommunitySubmission.kind == kind)
    if submission_status != "all":
        statement = statement.where(CommunitySubmission.status == submission_status)
    statement = statement.order_by(CommunitySubmission.created_at.desc(), CommunitySubmission.id.desc())
    return db.scalars(statement.limit(limit).offset(offset)).unique().all()


@app.patch(
    "/admin/submissions/{submission_id}",
    response_model=SubmissionResponse,
    tags=["Администрирование"],
)
def moderate_submission(
    submission_id: int,
    payload: SubmissionModeration,
    db: Session = Depends(get_db),
    admin: dict = Depends(require_admin),
):
    submission = db.get(CommunitySubmission, submission_id, with_for_update=True)
    if submission is None:
        raise HTTPException(status_code=404, detail="Предложение не найдено")
    if submission.status != "pending" and not (submission.kind == "comment" and submission.status != payload.status):
        raise HTTPException(status_code=409, detail="Предложение уже обработано")

    if payload.status == "approved" and submission.kind == "place_suggestion":
        slug = make_slug(submission.name or "new-place")
        candidate = slug
        suffix = 2
        while db.scalar(select(Attraction.id).where(Attraction.slug == candidate)) is not None:
            ending = f"-{suffix}"
            candidate = f"{slug[:220 - len(ending)]}{ending}"
            suffix += 1

        attraction = Attraction(
            name=submission.name or "Новое место",
            slug=candidate,
            short_description=submission.content[:500],
            photos=submission.photos,
            image_url=submission.photos[0] if submission.photos else None,
            access_info=submission.extra_info,
            description=submission.content,
            category_id=submission.category_id,
            region_id=submission.region_id,
            latitude=submission.latitude,
            longitude=submission.longitude,
            is_active=True,
        )
        db.add(attraction)
        db.flush()
        submission.attraction_id = attraction.id

    submission.status = payload.status
    submission.admin_note = payload.admin_note.strip() if payload.admin_note else None
    submission.moderated_by_user_id = admin["id"]
    submission.moderated_at = datetime.now(timezone.utc)
    subject = "Отзыв" if submission.kind == "comment" else "Предложение места"
    result = " одобрили." if payload.status == "approved" else " отклонили."
    notices.send(db, submission.user_id, "moderation", subject + result, "/account#profile")
    db.commit()
    db.refresh(submission)
    return db.scalars(
        select(CommunitySubmission)
        .options(
            joinedload(CommunitySubmission.attraction)
            .joinedload(Attraction.category),
            joinedload(CommunitySubmission.attraction)
            .joinedload(Attraction.region),
        )
        .where(CommunitySubmission.id == submission.id)
    ).unique().one()


@app.get(
    "/routes",
    response_model=list[RouteResponse],
    tags=["Туристические маршруты"],
)
def get_routes(db: Session = Depends(get_db)):
    statement = active_routes().order_by(TouristRoute.name)
    return db.scalars(statement).unique().all()


def active_routes():
    return (
        select(TouristRoute)
        .options(
            selectinload(TouristRoute.stops)
            .joinedload(RouteStop.attraction)
            .joinedload(Attraction.category),
            selectinload(TouristRoute.stops)
            .joinedload(RouteStop.attraction)
            .joinedload(Attraction.region),
        )
        .where(
            TouristRoute.is_active.is_(True),
            ~TouristRoute.stops.any(RouteStop.attraction.has(Attraction.is_active.is_(False))),
        )
    )


@app.get(
    "/routes/{route_id}",
    response_model=RouteResponse,
    tags=["Туристические маршруты"],
)
def get_route(
    route_id: int,
    db: Session = Depends(get_db),
):
    statement = active_routes().where(TouristRoute.id == route_id)
    route = db.scalars(statement).unique().first()

    if route is None:
        raise HTTPException(status_code=404, detail="Маршрут не найден")

    return route
