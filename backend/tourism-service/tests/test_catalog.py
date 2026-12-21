import os
import unittest

os.environ.setdefault("DATABASE_URL", "sqlite://")

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.database import Base
from app.models import Attraction, Category, Region, TouristRoute
from app.schemas import AttractionCreate, AttractionResponse, CATALOG, PHOTO_BY_URL
from scripts.load_catalog import DOCUMENT, ROUTES, load


class CatalogTests(unittest.TestCase):
    def test_points_photos_and_routes(self):
        self.assertGreaterEqual(sum("photo" in item for item in CATALOG.values()), 119)
        self.assertGreaterEqual(sum(bool(item.get("gallery")) for item in CATALOG.values()), 88)
        urls = set()
        self.assertGreaterEqual(sum("point" in item for item in CATALOG.values()), 173)
        for slug, item in CATALOG.items():
            if "category" in item:
                self.assertIn("point", item, slug)
                self.assertTrue(item["region"] and item["short_description"] and item["description"], slug)
            if "point" in item:
                lat, lon = item["point"]
                self.assertTrue(51.5 <= lat <= 56.6 and 53 <= lon <= 59.8, slug)
                self.assertTrue(item["source"].startswith("https://"))
            gallery = item.get("gallery", [])
            self.assertLessEqual(len(gallery), 8)
            if gallery:
                self.assertIn("photo", item)
                for frame in gallery:
                    self.assertTrue(frame["url"].startswith(f"/places/commons/gallery/{slug}-"))
                    self.assertTrue(frame["caption"])
            if "photo" in item:
                self.assertEqual(item["photo"]["url"], f"/places/commons/{slug}.jpg")
            for photo in ([item["photo"]] if "photo" in item else []) + gallery:
                self.assertNotIn(photo["url"], urls)
                urls.add(photo["url"])
                self.assertTrue(photo["author"] and photo["license"])
                self.assertTrue(photo["source"].startswith("https://commons.wikimedia.org/wiki/File:"))
                self.assertTrue(photo["license_url"].startswith("https://"))
        self.assertEqual(urls, set(PHOTO_BY_URL))
        self.assertEqual(len(ROUTES), len({r["slug"] for r in ROUTES}))
        for route in ROUTES:
            self.assertGreaterEqual(len(route["stops"]), 2)
            self.assertGreater(route["duration_hours"], 0)
            self.assertEqual(len({s["slug"] for s in route["stops"]}), len(route["stops"]), route["slug"])
            for stop in route["stops"]:
                self.assertIn("point", CATALOG[stop["slug"]])
                self.assertTrue(stop["notes"])

    def test_import_is_repeatable_and_preserves_edits(self):
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            names = {item[k] for item in CATALOG.values() for k in ("region", "previous_region") if k in item}
            regions = {name: Region(name=name) for name in names}
            db.add_all(regions.values())
            for slug in ("nature", "history", "culture"):
                db.add(Category(name=slug, slug=slug))
            db.flush()
            for slug, item in CATALOG.items():
                if "category" not in item:
                    db.add(Attraction(name=item["name"], slug=slug, short_description="Описание",
                                      category_id=1, region_id=regions[item.get("previous_region", "г. Уфа")].id))
            db.flush()
            museum = db.scalar(select(Attraction).filter_by(slug="blagoveschenskiy-istoriko-kraevedcheskiy-muzey"))
            museum.description = DOCUMENT[museum.name]["description"]
            museum.short_description = "Редакторская версия"
            counts = load(db)
            self.assertIn("Седова, 2", museum.description)
            self.assertEqual(museum.short_description, "Редакторская версия")
            self.assertTrue(AttractionResponse.model_validate(museum).location_source)
            museum.latitude = 55.01
            custom = AttractionResponse.model_validate(museum)
            self.assertFalse(custom.coordinate_source or custom.coordinate_note or custom.location_source)
            museum.latitude = CATALOG[museum.slug]["point"][0]
            self.assertEqual(counts["routes"], len(ROUTES))
            self.assertEqual(counts["covers"] + counts["gallery_photos"], len(PHOTO_BY_URL))
            self.assertEqual(counts["galleries"], sum(bool(item.get("gallery")) for item in CATALOG.values()))
            center = db.scalar(select(Attraction).filter_by(slug="mezhgorye-centralnyi"))
            self.assertIn("ЗАТО", center.access_info)
            self.assertIn("40 лет Победы", center.address)
            self.assertTrue(center.website_url.startswith("https://"))
            center.access_info = "Редакторское уточнение"
            self.assertEqual(load(db), {})
            self.assertEqual(center.access_info, "Редакторское уточнение")
            birsk = db.scalar(select(TouristRoute).filter_by(slug="birsk"))
            birsk.stops.pop(2)
            db.flush()
            birsk.stops[-1].position = 3
            original = birsk.stops[0].notes
            birsk.stops[0].notes = "Редакторская правка"
            self.assertEqual(load(db), {})
            birsk.stops[0].notes = original
            self.assertEqual(load(db), {"stops": 1})
            self.assertEqual(birsk.stops[2].attraction.slug, "trinity-birsk")
            self.assertEqual(load(db), {})
            waterfall = db.scalar(select(Attraction).filter_by(slug="gadelsha-waterfall"))
            self.assertEqual(waterfall.region.name, "Баймакский район")
            data = AttractionResponse.model_validate(waterfall)
            self.assertTrue(data.photo_credit and data.coordinate_source)
            gallery = [frame["url"] for frame in CATALOG[waterfall.slug]["gallery"]]
            self.assertEqual([credit.url for credit in data.gallery_credits], gallery)
            self.assertEqual(AttractionCreate.model_validate(data.model_dump()).photos, gallery)
            waterfall.photos = []
            self.assertEqual(load(db), {})
            self.assertEqual(waterfall.photos, [])
            custom_url = "https://example.org/own.jpg"
            waterfall.photos = [custom_url, gallery[0]]
            self.assertEqual(load(db), {})
            self.assertEqual(load(db, extend_gallery=waterfall.slug), {"galleries": 1, "gallery_photos": 1})
            self.assertEqual(waterfall.photos, [custom_url, *gallery])
            self.assertEqual(load(db, extend_gallery=waterfall.slug), {})
            self.assertEqual(AttractionResponse.model_validate(waterfall).gallery_credits, data.gallery_credits)
            waterfall.photos = [f"https://example.org/{i}.jpg" for i in range(7)]
            load(db, extend_gallery=waterfall.slug)
            self.assertEqual(len(waterfall.photos), 8)
            self.assertEqual(waterfall.photos[-1], gallery[0])
            waterfall.photos = None
            waterfall.image_url = "https://example.org/photo.jpg"
            waterfall.latitude = 52.8
            waterfall.region_id = regions["г. Уфа"].id
            load(db)
            self.assertEqual(waterfall.region_id, regions["г. Уфа"].id)
            self.assertEqual(waterfall.latitude, 52.8)
            self.assertEqual(waterfall.image_url, "https://example.org/photo.jpg")
            edited = AttractionResponse.model_validate(waterfall)
            self.assertIsNone(edited.coordinate_source)
            self.assertIsNone(edited.photo_credit)
            self.assertIsNone(waterfall.photos)
            self.assertEqual(len(db.scalars(select(TouristRoute)).all()), len(ROUTES))
