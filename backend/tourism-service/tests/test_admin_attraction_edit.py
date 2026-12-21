import io
import os
import tempfile
from pathlib import Path
from unittest.mock import patch
import unittest

os.environ.setdefault("DATABASE_URL", "sqlite://")

from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app, get_authenticated_user
from app.models import Attraction, Category, Region, TouristRoute, RouteStop


class AdminAttractionEditTests(unittest.TestCase):
    def test_local_photo_roundtrip(self):
        with tempfile.TemporaryDirectory() as folder, patch("app.media.MEDIA_DIR", Path(folder)):
            urls = []
            for fmt in ("JPEG", "PNG", "WEBP"):
                data = io.BytesIO()
                photo = Image.new("RGB", (3072, 1536), ("green", "blue", "red")[len(urls)])
                exif = Image.Exif()
                exif[274] = 6
                exif[270] = "private metadata"
                photo.save(data, fmt, exif=exif)
                files = {"content": data.getvalue(), "headers": {"content-type": f"image/{fmt.lower()}"}}
                result = self.client.post("/admin/photos", **files)
                self.assertEqual(result.status_code, 201, result.text)
                url = result.json()["url"]
                self.assertEqual(self.client.post("/admin/photos", **files).json()["url"], url)
                urls.append(url)
                response = self.client.get(url)
                self.assertEqual(response.headers["content-type"], "image/webp")
                with Image.open(io.BytesIO(response.content)) as saved:
                    self.assertEqual(saved.size, (1024, 2048))
                    self.assertEqual(saved.format, "WEBP")
                    self.assertFalse(saved.getexif())
            self.assertEqual(len(list(Path(folder).iterdir())), 3)
            body = self.payload(slug="photo-demo", image_url=urls[0], photos=urls[1:])
            created = self.client.post("/admin/attractions", json=body)
            self.assertEqual(created.status_code, 201, created.text)
            detail = self.client.get("/attractions/by-slug/photo-demo").json()
            self.assertEqual(detail["image_url"], urls[0])
            self.assertEqual(detail["photos"], urls[1:])
            self.assertIsNone(detail["photo_credit"])

    def test_photo_upload_rejects_bad_inputs_and_denies_non_admins(self):
        with tempfile.TemporaryDirectory() as folder, patch("app.media.MEDIA_DIR", Path(folder)):
            url = "/admin/photos"
            headers = {"content-type": "image/jpeg"}
            self.assertEqual(self.client.post(url, content=b"", headers=headers).status_code, 422)
            self.assertEqual(self.client.post(url, content=b"bad", headers=headers).status_code, 422)
            self.assertEqual(self.client.post(url, content=b"bad").status_code, 415)
            other = headers | {"origin": "https://example.org"}
            self.assertEqual(self.client.post(url, content=b"bad", headers=other).status_code, 403)
            with patch("app.media.MAX_BYTES", 3):
                self.assertEqual(self.client.post(url, content=b"abcd", headers=headers).status_code, 413)
                chunks = iter([b"ab", b"cd"])
                self.assertEqual(self.client.post(url, content=chunks, headers=headers).status_code, 413)
            self.assertEqual(self.client.get("/media/places/other.webp").status_code, 404)
            missing = "/media/places/" + "a" * 64 + ".webp"
            self.assertEqual(self.client.get(missing).status_code, 404)
            for changes in ({"image_url": missing}, {"photos": [missing]}):
                response = self.client.post("/admin/attractions", json=self.payload(**changes))
                self.assertEqual(response.status_code, 422)
            app.dependency_overrides[get_authenticated_user] = lambda: {"id": 8, "is_admin": False}
            self.assertEqual(self.client.post(url, content=b"bad", headers=headers).status_code, 403)
            del app.dependency_overrides[get_authenticated_user]
            self.assertEqual(self.client.post(url, content=b"bad", headers=headers).status_code, 401)
            self.assertFalse(list(Path(folder).iterdir()))

    def test_photo_content_and_resolution_are_checked_before_publication(self):
        with tempfile.TemporaryDirectory() as folder, patch("app.media.MEDIA_DIR", Path(folder)):
            url = "/admin/photos"
            headers = {"content-type": "image/png"}
            first = Image.new("RGB", (16, 12), "red")
            buffer = io.BytesIO()
            first.save(buffer, format="PNG")
            mismatch = self.client.post(url, content=buffer.getvalue(), headers={"content-type": "image/jpeg"})
            self.assertEqual(mismatch.status_code, 422)
            with patch("app.media.MAX_PIXELS", 100):
                oversized = self.client.post(url, content=buffer.getvalue(), headers=headers)
                self.assertEqual(oversized.status_code, 413)
            frames = io.BytesIO()
            first.save(frames, format="PNG", save_all=True, append_images=[Image.new("RGB", first.size, "blue")])
            animated = self.client.post(url, content=frames.getvalue(), headers=headers)
            self.assertEqual(animated.status_code, 422)
            self.assertFalse(list(Path(folder).iterdir()))

    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        category = Category(name="Природа", slug="nature")
        region = Region(name="Ишимбайский район", region_type="район")
        self.db.add_all([category, region])
        self.db.flush()
        self.category = category
        self.region = region
        self.attraction = Attraction(
            name="Шихан Торатау",
            slug="toratau",
            short_description="Природный памятник Башкортостана.",
            category_id=category.id,
            region_id=region.id,
            is_active=True,
        )
        self.db.add(self.attraction)
        self.db.flush()
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_authenticated_user] = lambda: {"id": 7, "is_admin": True}
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides.clear()
        self.db.close()
        self.engine.dispose()

    def payload(self, **overrides):
        payload = {
            "name": "Торатау — обновлённая карточка",
            "slug": "toratau",
            "short_description": "Обновлённое краткое описание шихана.",
            "description": "Подробная история и полезная информация.",
            "category_id": self.category.id,
            "region_id": self.region.id,
            "address": "Ишимбайский район",
            "latitude": 53.7,
            "longitude": 56.1,
            "image_url": "https://example.test/toratau.jpg",
            "opening_hours": "Круглосуточно",
            "ticket_price": "Бесплатно",
            "phone": "+7 347 000-00-00",
            "website_url": "https://example.test",
            "social_links": ["https://example.test/social"],
            "public_transport": "Автобус до остановки",
            "parking_info": "Парковка у подножия",
            "access_info": "Подъём пешком по тропе",
            "duration_minutes": 180,
            "best_season": "Лето",
        }
        payload.update(overrides)
        return payload

    def test_route_detail_matches_list_and_protects_stops(self):
        route = TouristRoute(name="Урал", slug="ural", description="По горам")
        route.stops.append(RouteStop(position=1, attraction=self.attraction))
        self.db.add(route)
        self.db.commit()
        result = self.client.get(f"/routes/{route.id}")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json(), self.client.get("/routes").json()[0])
        self.assertEqual(self.client.get("/routes/9876").status_code, 404)
        self.assertEqual(self.client.delete(f"/admin/attractions/{self.attraction.id}").status_code, 409)

    def test_archive_is_reversible_and_admin_only(self):
        path = f"/admin/attractions/{self.attraction.id}"
        self.assertEqual(self.client.delete(path).status_code, 204)
        self.assertEqual(self.client.get("/attractions").json(), [])
        self.assertEqual(self.client.get("/attractions/by-slug/toratau").status_code, 404)
        self.assertTrue(self.client.post(path + "/restore").json()["is_active"])
        app.dependency_overrides[get_authenticated_user] = lambda: {"id": 8, "is_admin": False}
        self.assertEqual(self.client.delete(path).status_code, 403)
        self.assertEqual(self.client.post(path + "/restore").status_code, 403)

    def test_gallery_facts_and_filters(self):
        photos = ["https://example.com/peak.jpg"]
        facts = ["Тестовый факт"]
        path = f"/admin/attractions/{self.attraction.id}"
        result = self.client.patch(path, json=self.payload(photos=photos, facts=facts))
        self.assertEqual(result.json()["photos"], photos)
        params = {"q": "Ишимбайский", "season": "Лето", "sort": "duration"}
        items = self.client.get("/attractions", params=params).json()
        self.assertEqual(items[0]["facts"], facts)
        self.db.add(Attraction(name="Абзац", slug="abc", short_description="Без фото",
                               category_id=self.category.id, region_id=self.region.id))
        self.db.commit()
        ordered = self.client.get("/attractions?sort=photos").json()
        self.assertEqual(ordered[0]["id"], self.attraction.id)
        self.assertEqual(self.client.get("/attractions", params={"season": "Зима"}).json(), [])
        self.assertEqual(self.client.get("/attractions?sort=bad").status_code, 422)

    def test_suggestion_is_private_until_approved(self):
        data = dict(name="Смотровая площадка", content="На берегу реки",
                    latitude=54, longitude=56, category_id=self.category.id, region_id=self.region.id,
                    photos=["https://example.com/river.jpg"], extra_info="Идти пешком")
        for invalid in ({"photos": ["file:///tmp/photo"]}, {"name": "   "}, {"longitude": 190}):
            self.assertEqual(self.client.post("/submissions/places", json=data | invalid).status_code, 422)
        submission = self.client.post("/submissions/places", json=data).json()
        path = f"/admin/submissions/{submission['id']}"
        self.assertEqual(len(self.client.get("/attractions").json()), 1)
        result = self.client.patch(path, json={"status": "approved"})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["attraction"]["photos"], data["photos"])
        self.assertEqual(len(self.client.get("/attractions").json()), 2)
        self.assertEqual(self.client.patch(path, json={"status": "approved"}).status_code, 409)

    def test_admin_can_edit_an_existing_attraction(self):
        response = self.client.patch(
            f"/admin/attractions/{self.attraction.id}",
            json=self.payload(),
        )

        self.assertEqual(response.status_code, 200)
        saved = response.json()
        self.assertEqual(saved["id"], self.attraction.id)
        self.assertEqual(saved["name"], "Торатау — обновлённая карточка")
        self.assertEqual(saved["phone"], "+7 347 000-00-00")
        self.assertEqual(saved["social_links"], ["https://example.test/social"])
        self.assertTrue(self.db.get(Attraction, self.attraction.id).is_active)

    def test_admin_catalog_includes_inactive_attractions(self):
        self.attraction.is_active = False
        self.db.commit()

        response = self.client.get("/admin/attractions")

        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["id"] for item in response.json()], [self.attraction.id])

    def test_non_admin_cannot_read_admin_catalog(self):
        app.dependency_overrides[get_authenticated_user] = lambda: {"id": 9, "is_admin": False}

        response = self.client.get("/admin/attractions")

        self.assertEqual(response.status_code, 403)

    def test_edit_rejects_a_slug_used_by_another_attraction(self):
        other = Attraction(
            name="Другая гора",
            slug="other-mountain",
            short_description="Ещё одно природное место.",
            category_id=self.category.id,
            region_id=self.region.id,
        )
        self.db.add(other)
        self.db.flush()

        response = self.client.patch(
            f"/admin/attractions/{self.attraction.id}",
            json=self.payload(slug="other-mountain"),
        )

        self.assertEqual(response.status_code, 409)

    def test_non_admin_cannot_edit_an_attraction(self):
        app.dependency_overrides[get_authenticated_user] = lambda: {"id": 9, "is_admin": False}

        response = self.client.patch(
            f"/admin/attractions/{self.attraction.id}",
            json=self.payload(),
        )

        self.assertEqual(response.status_code, 403)


if __name__ == "__main__":
    unittest.main()
