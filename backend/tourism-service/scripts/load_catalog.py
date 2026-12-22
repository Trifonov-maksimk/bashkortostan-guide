"""Apply reviewed additions in one transaction. Preview unless --apply is passed."""
import argparse
import json
from collections import Counter
from pathlib import Path

from sqlalchemy import select

from app.database import SessionLocal
from app.models import Attraction, Category, Region, RouteStop, TouristRoute
from app.schemas import CATALOG
from scripts.visit_info import supplement
from scripts.load_events import load_events
from scripts.load_facilities import load_facilities

ROUTES = json.loads((Path(__file__).resolve().parents[1] / "data/routes.json").read_text("utf-8"))
DOCUMENT = {
    item["name"]: item for item in json.loads(
        (Path(__file__).resolve().parents[1] / "data/document_places.json").read_text("utf-8")
    )
}


def extend_birsk(db, plan, cathedral):
    """Only upgrade the unchanged, three-stop edition of the Birsk walk."""
    route = db.scalar(select(TouristRoute).where(TouristRoute.slug == "birsk").with_for_update())
    if not route.is_active or any(getattr(route, k) != plan[k] for k in
                                  ("name", "description", "difficulty", "duration_hours")):
        return False
    old = [item for item in plan["stops"] if item["slug"] != cathedral.slug]
    if len(route.stops) != 3 or len(old) != 3:
        return False
    for i, (stop, item) in enumerate(zip(route.stops, old, strict=True), 1):
        if (stop.position != i or stop.attraction.slug != item["slug"] or
                stop.notes != item["notes"] or stop.travel_minutes_from_previous is not None):
            return False
    route.stops[-1].position = 4
    db.flush()  # free the unique (route_id, position) slot before the insert
    route.stops.insert(2, RouteStop(position=3, attraction=cathedral, notes=plan["stops"][2]["notes"]))
    return True


def load(db, *, extend_gallery=None):
    result = Counter()
    regions = {r.name: r for r in db.scalars(select(Region))}
    categories = {c.slug: c for c in db.scalars(select(Category))}
    places = {p.slug: p for p in db.scalars(
        select(Attraction).where(Attraction.slug.in_(CATALOG)).with_for_update()
    )}
    for slug, entry in CATALOG.items():
        place = places.get(slug)
        if place is None:
            if "category" not in entry:
                raise ValueError(f"Нет базовой записи {slug}. Проверьте импорт документов.")
            place = Attraction(
                slug=slug, name=entry["name"], region_id=regions[entry["region"]].id,
                category_id=categories[entry["category"]].id,
                short_description=entry["short_description"], description=entry["description"],
                address=entry.get("address"), website_url=entry.get("website_url"),
                access_info=entry.get("access_info"),
            )
            places[slug] = place
            db.add(place)
            result["created"] += 1
        elif place.name != entry["name"] or not place.is_active:
            result["protected"] += 1
            continue

        if "point" in entry:
            current = [place.latitude, place.longitude]
            if current == [None, None] or current == entry.get("seed_point"):
                place.latitude, place.longitude = entry["point"]
                result["points"] += 1
            elif current != entry["point"]:
                result["preserved_points"] += 1

        if "photo" in entry and not place.image_url and not place.photos:
            place.image_url = entry["photo"]["url"]
            result["covers"] += 1
        # A list, even an empty one, may be a deliberate edit in the admin panel.
        if entry.get("gallery") and place.image_url == entry["photo"]["url"]:
            if place.photos is None or slug == extend_gallery:
                urls = list(place.photos or [])
                for photo in entry["gallery"]:
                    if len(urls) >= 8:
                        break
                    if photo["url"] not in urls and photo["url"] != place.image_url:
                        urls.append(photo["url"])
                added = len(urls) - len(place.photos or [])
                if added:
                    place.photos = urls
                    result["galleries"] += 1
                    result["gallery_photos"] += added
        # Update only fields that still exactly match the original document.
        if "text_correction" in entry:
            original = DOCUMENT[place.name]
            for field in ("description", "short_description"):
                revised = entry["text_correction"][field]
                if getattr(place, field) == original[field] and revised != original[field]:
                    setattr(place, field, revised)
                    result["corrected_fields"] += 1
        if "previous_region" in entry and place.region_id == regions[entry["previous_region"]].id:
            place.region_id = regions[entry["region"]].id
            result["reassigned"] += 1
        if "seed_description" in entry and entry["seed_description"] == place.description:
            place.description = place.description.replace("Учалинском районе", "Баймакском районе")
            result["descriptions"] += 1

    db.flush()
    existing = set(db.scalars(select(TouristRoute.slug)))
    for plan in ROUTES:
        if plan["slug"] in existing and plan["slug"] != "birsk":
            continue
        stops = [places[item["slug"]] for item in plan["stops"]]
        if any(not p.is_active or p.name != CATALOG[p.slug]["name"] or
               p.latitude is None or p.longitude is None for p in stops):
            result["skipped_routes"] += 1
            continue
        if plan["slug"] in existing:
            if extend_birsk(db, plan, places["trinity-birsk"]):
                result["stops"] += 1
            continue
        route = TouristRoute(**{k: v for k, v in plan.items() if k != "stops"},
                             start_point=stops[0].name, end_point=stops[-1].name)
        route.stops = [
            RouteStop(position=i, attraction=place, notes=item["notes"])
            for i, (place, item) in enumerate(zip(stops, plan["stops"], strict=True), 1)
        ]
        db.add(route)
        result["routes"] += 1
        result["stops"] += len(stops)
    db.flush()
    count = supplement(db)
    if count:
        result["visit_info"] = count
    events = load_events(db)
    if events:
        result["events"] = events
    facilities = load_facilities(db)
    if facilities:
        result["facilities"] = facilities
    return dict(result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--extend-gallery", metavar="SLUG", help="Append to this existing gallery, preserving its photos")
    args = parser.parse_args()
    with SessionLocal() as session:
        counts = load(session, extend_gallery=args.extend_gallery)
        if args.apply:
            session.commit()
        print("Applied" if args.apply else "Preview", counts)
