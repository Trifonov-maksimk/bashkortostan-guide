import os
import unittest

os.environ.setdefault("DATABASE_URL", "sqlite://")

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app, get_authenticated_user
from app.models import Attraction, Category, Region


class AdminAttractionEditTests(unittest.TestCase):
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
