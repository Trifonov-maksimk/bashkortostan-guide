"""Store only canonical VK references. Never render submitted HTML or fetch third-party links."""
import re
from html.parser import HTMLParser
from urllib.parse import parse_qs, urlencode, urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field, StrictBool
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app import media
from app.database import get_db
from app.models import Attraction, Region, Video


class Source(BaseModel, str_strip_whitespace=True, extra="forbid"):
    source: str = Field(min_length=1, max_length=4096)


class VideoInput(Source):
    title: str = Field(min_length=2, max_length=180)
    cover: str | None = Field(None, max_length=128)
    duration: int | None = Field(None, gt=0, le=86400)
    region_id: int | None = Field(None, gt=0)
    attraction_id: int | None = Field(None, gt=0)
    portrait: StrictBool = True
    featured: StrictBool = False
    preview: StrictBool = False
    published: StrictBool = False
    position: int = Field(0, ge=0, le=99999)


class Frame(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        if tag == "iframe":
            self.urls.extend(v for k, v in attrs if k == "src" and v)


def parse_source(source):
    invalid = HTTPException(422, "Вставьте HTTPS-ссылку на ролик или клип ВК либо код встраивания из «Поделиться».")
    try:
        if source.startswith("<"):
            frame = Frame()
            frame.feed(source)
            frame.close()
            if len(frame.urls) != 1:
                raise invalid
            source = frame.urls[0]
        url = urlsplit(source)
        query = parse_qs(url.query, max_num_fields=64)
    except (ValueError, AssertionError) as exc:
        raise invalid from exc
    host = url.netloc.lower()
    if url.scheme != "https" or not re.fullmatch(r"(?:(?:www|m)\.)?(?:vk\.ru|vk\.com|vkvideo\.ru)", host):
        raise invalid
    clip = False
    options = {}
    if url.path == "/video_ext.php":
        owner, video = query.get("oid", [""])[0], query.get("id", [""])[0]
        if "hash" in query:
            value = query["hash"][0]
            if not re.fullmatch(r"[0-9a-zA-Z_-]{1,256}", value):
                raise invalid
            options["hash"] = value
        if query.get("hd", [""])[0] in ("0", "1", "2", "3", "4"):
            options["hd"] = query["hd"][0]
    else:
        target = query.get("z", [url.path.strip("/")])[0].split("/", 1)[0]
        match = re.fullmatch(r"(clip|video)(-?[1-9][0-9]{0,18})_([1-9][0-9]{0,18})", target)
        if not match:
            raise invalid
        kind, owner, video = match.groups()
        clip = kind == "clip"
        host = "vkvideo.ru"
    key = owner + "_" + video
    if not re.fullmatch(r"-?[1-9][0-9]{0,18}_[1-9][0-9]{0,18}", key):
        raise invalid
    params = urlencode(dict(oid=owner, id=video, **options))
    return dict(vk_id=key, original=("https://vk.ru/clip" if clip else "https://vkvideo.ru/video") + key,
                player=f"https://{host}/video_ext.php?{params}")


def view(item):
    place = item.attraction
    area = item.region or (place.region if place else None)
    return dict(id=item.id, title=item.title, original=item.original, player=item.player,
                cover=item.cover, duration=item.duration, position=item.position,
                portrait=item.portrait, featured=item.featured, preview=item.preview, published=item.published,
                region_id=item.region_id, attraction_id=item.attraction_id,
                region=dict(id=area.id, name=area.name, parent_id=area.parent_id) if area else None,
                place=dict(id=place.id, name=place.name, slug=place.slug, image_url=place.image_url,
                           latitude=place.latitude, longitude=place.longitude, active=place.is_active,
                           routable=any(x is not None for x in (place.latitude, place.parking_latitude,
                                                                place.trailhead_latitude))) if place else None)


def save(db, item, data):
    source = parse_source(data.source)
    if data.cover and not media.is_upload(data.cover):
        raise HTTPException(422, "Загрузите обложку через редактор.")
    region = db.get(Region, data.region_id) if data.region_id else None
    if data.region_id and not region:
        raise HTTPException(422, "Территория не найдена.")
    if data.attraction_id:
        place = db.get(Attraction, data.attraction_id)
        if not place or (data.published and not place.is_active):
            raise HTTPException(422, "Выберите доступное место или уберите привязку.")
        if region and region.id not in (place.region_id, place.region.parent_id):
            raise HTTPException(422, "Место находится в другой территории.")
    # Editing a saved clip via its canonical player must keep the original clip link.
    if item.player == source["player"] and data.source == item.player:
        source["original"] = item.original
    for key, value in (data.model_dump(exclude={"source"}) | source).items():
        setattr(item, key, value)
    db.add(item)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Этот ролик уже есть в видеотеке. Откройте его для редактирования.") from exc
    db.refresh(item)
    return view(item)


def router(require_admin, check_origin):
    api = APIRouter(tags=["Видеотека"])
    admin = APIRouter(prefix="/admin/videos", dependencies=[Depends(require_admin), Depends(check_origin)])
    base = select(Video).options(joinedload(Video.attraction).joinedload(Attraction.region),
                                 joinedload(Video.region)).order_by(Video.position, Video.id.desc())

    @api.get("/videos")
    def listing(response: Response, featured: bool = False, attraction_id: int | None = Query(None, gt=0),
                db: Session = Depends(get_db)):
        response.headers["Cache-Control"] = "no-store"
        stmt = base.where(Video.published.is_(True), or_(
            Video.attraction_id.is_(None), Video.attraction.has(Attraction.is_active.is_(True))))
        if featured:
            stmt = stmt.where(Video.featured.is_(True))
        if attraction_id:
            stmt = stmt.where(Video.attraction_id == attraction_id)
        return [view(item) for item in db.scalars(stmt)]

    @admin.get("")
    def manage(response: Response, db: Session = Depends(get_db)):
        response.headers["Cache-Control"] = "private, no-store"
        return [view(item) for item in db.scalars(base)]

    @admin.post("/preview")
    def preview(data: Source):
        return parse_source(data.source)

    @admin.post("", status_code=201)
    def create(data: VideoInput, db: Session = Depends(get_db)):
        return save(db, Video(), data)

    @admin.patch("/{key}")
    def edit(key: int, data: VideoInput, db: Session = Depends(get_db)):
        item = db.get(Video, key, with_for_update=True)
        if not item:
            raise HTTPException(404, "Видео не найдено.")
        return save(db, item, data)

    @admin.delete("/{key}", status_code=204)
    def remove(key: int, db: Session = Depends(get_db)):
        item = db.get(Video, key, with_for_update=True)
        if not item:
            raise HTTPException(404, "Видео не найдено.")
        db.delete(item)
        db.commit()

    api.include_router(admin)
    return api
