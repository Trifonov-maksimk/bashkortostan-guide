"""Deterministic recommendations. No private account or model access."""
import math
import re
import time
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator

UFA = timezone(timedelta(hours=5))
PlaceId = Annotated[int, Field(gt=0, strict=True)]
Theme = Literal["nature", "culture", "history", "water", "mountains", "museum", "wellness"]
THEMES = {
    "nature": r"природ|парк|сад |лес|водопад|заповед",
    "culture": r"культур|мечет|театр|храм|церк|галере",
    "history": r"истори|памятник|монумент|купеч|архитект",
    "water": r"оз[её]р|водопад|водохранилищ|источник|берег|рек[аиу]",
    "mountains": r"гора\b|горы|горн|шихан|скал|хребет|вершин|поход",
    "museum": r"музе|выставк|галере",
    "wellness": r"оздоров|санатор|курорт",
}
LEVEL = {"easy": 1, "moderate": 2, "hard": 3}
SEASONS = ("зим", "весн", "лет", "осен")


def today():
    return datetime.now(UFA).date()


class Input(BaseModel, extra="forbid", strict=True):
    pass


class Point(Input):
    latitude: float = Field(ge=51.5, le=56.6)
    longitude: float = Field(ge=53, le=60.01)


class Preferences(Input):
    origin: Point
    day: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    minutes: int = Field(default=480, ge=30, le=1440)
    budget: int | None = Field(default=None, ge=0, le=1000000)
    mode: Literal["auto", "pedestrian"] = "auto"
    party: Literal["solo", "couple", "family", "friends"] = "solo"
    interests: list[Theme] = Field(default_factory=list, max_length=7)
    fitness: Literal["easy", "moderate", "hard"] = "moderate"
    pets: bool = False
    mobility: bool = False
    return_home: bool = True
    allowance: int = Field(default=45, ge=5, le=360)
    favorites: list[PlaceId] = Field(default_factory=list, max_length=1000)
    wanted: list[PlaceId] = Field(default_factory=list, max_length=1000)
    visited: list[PlaceId] = Field(default_factory=list, max_length=1000)

    @field_validator("day")
    @classmethod
    def future_date(cls, value):
        if date.fromisoformat(value) < today():
            raise ValueError("Выберите сегодняшнюю или будущую дату")
        return value


def trip_question(text, places):
    text = text.lower().replace("ё", "е")
    if not re.search(r"маршрут|поездк|куда на выходн|съезд|поеха|путешеств|прогулк|выезжа", text):
        return None
    city = re.search(r"\b(?:из|от)\s+([а-я-]{3,})", text)
    area = city[1].rstrip("аыяи") if city else "уф"

    def matches(p):
        region = p["region"]["name"].lower().replace("ё", "е").removeprefix("г. ")
        return region.rstrip("аыяи") == area and point(p, "auto")

    anchors = {"уф": "gostiny-dvor-ufa", "стерлитамак": "sterlitamakskiy-istoriko-kraevedcheskiy-muzey",
               "бирск": "birskiy-istoricheskiy-muzey"}
    mode = "pedestrian" if re.search("пеш|без машин", text) else "auto"
    origin = next((p for p in places if p["slug"] == anchors.get(area) and point(p, mode)), None)
    origin = origin or next((p for p in places if matches(p) and not re.match("тест", p["name"], re.I)), None)
    if not origin or not point(origin, mode):
        return {}
    day = today()
    when = re.search(r"\b(\d{4}-\d\d-\d\d|\d\d\.\d\d\.\d{4})\b", text)
    if when:
        try:
            day = date.fromisoformat(when[1]) if "-" in when[1] else datetime.strptime(when[1], "%d.%m.%Y").date()
        except ValueError:
            return {}
    elif "завтра" in text:
        day += timedelta(days=2 if "послезавтра" in text else 1)
    elif "выходн" in text:
        day += timedelta(days=(5 - day.weekday()) % 7)
    hours = re.search(r"\b(\d+(?:[.,]\d+)?)\s*ч(?:ас\w*)?\b", text)
    money = re.search(r"\b(\d+(?:[ \u00a0]\d{3})*)\s*(?:руб|₽|р\b)", text)
    if hours and len(hours[1]) > 7:
        return {}
    minutes = round(float(hours[1].replace(",", ".")) * 60) if hours else 480
    budget = int("".join(money[1].split())) if money else 0 if "бесплат" in text else None
    if day < today() or not 30 <= minutes <= 1440 or (budget or 0) > 1000000:
        return {}
    party = ("family" if re.search("дет|ребен|семь", text) else "friends" if "друз" in text
             else "couple" if re.search("вдвоем|девушк|парнем|женой|мужем", text) else "solo")
    prefs = Preferences(origin=point(origin, mode), day=day.isoformat(), minutes=minutes,
                        budget=budget, party=party,
                        mode=mode, return_home=not re.search("в одну сторону|без возвращения", text),
                        pets=bool(re.search("собак|питомц", text)), mobility="коляск" in text,
                        fitness="easy" if re.search("легк|несложн", text) else "moderate",
                        interests=[k for k, pattern in THEMES.items() if re.search(pattern, text)])
    # Named destinations constrain the search rather than just influencing the score.
    words = set(re.findall(r"[а-я-]{5,}", text[:city.start()] + text[city.end():] if city else text))
    words -= {"музей", "республики", "природные", "башкортостан", "башкортостана", "памятник",
              "истории", "исторический", "города", "театр", "озеро", "шихан", "пещера", "река", "мечеть"}
    names = {p["id"]: set(re.findall(r"[а-я-]{5,}", p["name"].lower().replace("ё", "е"))) for p in places}
    targets = {i for word in words for i, value in names.items() if word in value
               and sum(word in item for item in names.values()) == 1}
    return origin["name"], prefs, targets


def point(place, mode):
    prefix = "parking_" if mode == "auto" else "trailhead_"
    for key in (prefix, ""):
        lat, lon = place.get(key + "latitude"), place.get(key + "longitude")
        if lat is not None and lon is not None and 51.5 <= lat <= 56.6 and 53 <= lon <= 60.01:
            return Point(latitude=lat, longitude=lon)


def km(a, b):
    x = math.radians(b.longitude - a.longitude) * math.cos(math.radians((a.latitude + b.latitude) / 2))
    return 6371 * math.hypot(x, math.radians(b.latitude - a.latitude))


def price(value):
    text = (value or "").strip().lower()
    if text in ("бесплатно", "вход свободный", "вход бесплатный"):
        return 0
    # Do not parse ranges, group fees or discounts as a standard adult price.
    match = re.fullmatch(r"(\d{1,7})\s*(?:₽|руб\.?|рублей)(?:\s*\(взрослый\))?", text)
    return int(match[1]) if match else None


def tags(place):
    text = (place["name"] + " " + place["category"]["name"]).lower()
    return {key for key, pattern in THEMES.items() if re.search(pattern, text)}


def candidates(places, prefs):
    day = date.fromisoformat(prefs.day)
    season = SEASONS[(day.month % 12) // 3]
    known = set(prefs.visited)
    saved = set(prefs.favorites + prefs.wanted)
    liked = [p for p in places if p["id"] in saved | known]
    similar = {tag for p in liked for tag in tags(p)}
    explored = {p["region"].get("parent_id") or p["region_id"] for p in liked if p["id"] in known}
    requirements = {"children": prefs.party == "family", "pets": prefs.pets, "mobility": prefs.mobility}
    labels = {"children": "Посещение с детьми", "pets": "Вход с животными", "mobility": "Доступная среда"}
    selected = []
    for p in places:
        dest = point(p, prefs.mode)
        info = p.get("visit_info") or {}
        if (not dest or p["id"] in known or p.get("is_active") is False
                or re.search(r"\bтест|\btest\b", p["name"], re.I)):
            continue
        distance = km(prefs.origin, dest)
        if distance < .05 or distance > prefs.minutes * (0.095 if prefs.mode == "pedestrian" else 2):
            continue
        if day.month in info.get("closed_months", []) or day.weekday() in info.get("closed_days", []):
            continue
        difficulty = info.get("difficulty")
        if LEVEL.get(difficulty, 0) > LEVEL[prefs.fitness]:
            continue
        if any(active and info.get(k) == "no" for k, active in requirements.items()):
            continue
        interests = tags(p)
        if prefs.interests and not interests.intersection(prefs.interests):
            continue
        fee = price(p.get("ticket_price"))
        stay = p.get("duration_minutes") or prefs.allowance
        if stay >= prefs.minutes or (prefs.budget is not None and (fee or 0) > prefs.budget):
            continue
        reasons, warnings = [], []
        score = -distance * (4 if prefs.mode == "pedestrian" else .18)

        def boost(weight, reason):
            nonlocal score
            score += weight
            reasons.append(reason)

        if p["id"] in saved:
            boost(14, "Вы хотели здесь побывать" if p["id"] in prefs.wanted else "В вашем избранном")
        elif interests & similar:
            boost(7, "Похоже на ваши любимые или посещённые места")
        if explored and (p["region"].get("parent_id") or p["region_id"]) not in explored:
            boost(3, "Новая для вас территория")
        if season in (p.get("best_season") or "").lower():
            boost(4, "Рекомендованный сезон")
        if difficulty:
            boost(2, "Подходит по сложности")
        else:
            warnings.append("Сложность не указана")
        for key, active in requirements.items():
            if not active:
                continue
            if info.get(key) == "yes":
                boost(6, labels[key] + " · да")
            else:
                warnings.append(labels[key] + (" · ограничения" if info.get(key) == "limited" else " · уточните"))
        if prefs.party == "couple" and interests & {"water", "culture", "nature"}:
            boost(2, "Для прогулки вдвоём")
        if prefs.party == "friends" and interests & {"mountains", "nature", "museum"}:
            boost(2, "Для совместной поездки")
        if prefs.budget is not None and fee is not None:
            boost(4, "Цена билета известна")
        if info.get("restrictions"):
            warnings.append(info["restrictions"])
        if not reasons:
            distance_label = f"{distance:.1f}".replace(".", ",")
            reasons.append(f"{p['category']['name']} · {distance_label} км от старта по прямой")
        score += bool(p.get("duration_minutes")) * 2 + bool(p.get("image_url"))
        selected.append(dict(id=p["id"], name=p["name"], slug=p["slug"], region=p["region"]["name"],
                             image=p.get("image_url"), stay=stay, estimated=not p.get("duration_minutes"),
                             fee=fee, reasons=reasons, warnings=warnings,
                             point=dest, score=score))
    return sorted(selected, key=lambda item: (-item["score"], item["id"]))


def generate(places, prefs, route):
    """Verify shortlists over the road network. No straight-line fallback."""
    pool = candidates(places, prefs)
    routes, used, attempts = [], set(), 0
    deadline = time.monotonic() + 15
    for first in pool:
        if len(routes) == 3 or attempts >= 9 or time.monotonic() >= deadline:
            break
        if first["id"] in used:
            continue
        group = [first]
        nearby = sorted(pool[:60], key=lambda p: km(first["point"], p["point"]) - p["score"] * .15)
        for other in nearby:
            if other["id"] in used or km(first["point"], other["point"]) < .1:
                continue
            if sum(p["stay"] for p in group) + other["stay"] >= prefs.minutes:
                continue
            if prefs.budget is not None and sum(p["fee"] or 0 for p in group) + (other["fee"] or 0) > prefs.budget:
                continue
            group.append(other)
            break
        while group and attempts < 9 and time.monotonic() < deadline:
            points = [prefs.origin, *(p["point"] for p in group)]
            if prefs.return_home:
                points.append(prefs.origin)
            attempts += 1
            path = route(prefs.mode, [p.model_dump() for p in points])
            seconds = path["route"]["duration"] if path else 0
            if path and seconds > 0 and seconds + 60 * sum(p["stay"] for p in group) <= prefs.minutes * 60:
                stops = [{k: v for k, v in p.items() if k not in ("score", "point")} for p in group]
                routes.append(dict(stops=stops, distance=path["route"]["distance"], seconds=seconds,
                                   offroad=any(w["distance"] > 75 for w in path["waypoints"])))
                used.update(p["id"] for p in group)
                break
            group.pop()
    return routes
