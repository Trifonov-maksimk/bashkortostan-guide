import io
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ.setdefault("DATABASE_URL", "sqlite://")

from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from fastapi.testclient import TestClient
from PIL import Image

from app.database import Base, get_db
from app.main import app, get_authenticated_user
from app.models import Attraction, Category, CommunitySubmission, Region


class AttractionReviewTests(unittest.TestCase):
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
        self.user_id = 7
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_authenticated_user] = lambda: {"id": self.user_id, "is_admin": False}
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides.clear()
        self.db.close()
        self.engine.dispose()

    def test_photo_ownership_limits_and_removal(self):
        path = "/submissions/comments/with-photos"
        data = {"attraction_id": self.attraction.id, "content": "Снимок из поездки", "rating": 4}
        buf = io.BytesIO()
        Image.new("RGB", (20, 30), "green").save(buf, "PNG")
        file = ("files", ("photo.png", buf.getvalue(), "image/png"))
        with tempfile.TemporaryDirectory() as tmp, patch("app.media.MEDIA_DIR", Path(tmp)):
            self.assertEqual(self.client.post(path, data=data, files=[file] * 5).status_code, 400)
            created = self.client.post(path, data=data, files=[file, file])
            self.assertEqual(created.status_code, 201)
            url, = created.json()["photos"]
            review_id = created.json()["id"]
            self.assertEqual(self.client.get(url).status_code, 401)
            with patch("app.main.get_authenticated_user", return_value={"id": 23, "is_admin": False}):
                self.assertEqual(self.client.get(url).status_code, 404)
            with patch("app.main.get_authenticated_user", return_value={"id": self.user_id, "is_admin": False}):
                image = self.client.get(url)
                self.assertEqual(image.headers["cache-control"], "private, no-store")
                self.assertEqual(Image.open(io.BytesIO(image.content)).format, "WEBP")
            self.assertEqual(self.client.get("/media/places/" + url.split("/")[-1]).status_code, 404)
            edit = f"/submissions/comments/{review_id}/with-photos"
            fields = {"content": "Новая фотография", "rating": 5}
            self.assertEqual(self.client.patch(edit, data=fields | {"keep": url}).json()["photos"], [url])
            self.assertEqual(self.client.patch(edit, data=fields).json()["photos"], [])
            self.assertFalse(list(Path(tmp).rglob("*.webp")))

    def test_review_validation_and_remoderation(self):
        place = self.attraction.id
        payload = {"attraction_id": place, "content": "   ", "rating": 5}
        self.assertEqual(self.client.post("/submissions/comments", json=payload).status_code, 422)
        result = self.client.post("/submissions/comments", json=payload | {"content": "Отличный вид"})
        path = f"/admin/submissions/{result.json()['id']}"
        self.assertEqual(self.client.patch(path, json={"status": "approved"}).status_code, 403)
        app.dependency_overrides[get_authenticated_user] = lambda: {"id": 9, "is_admin": True}
        for state, count in (("approved", 1), ("rejected", 0)):
            self.assertEqual(self.client.patch(path, json={"status": state}).status_code, 200)
            summary = self.client.get(f"/attractions/{place}/reviews").json()
            self.assertEqual(summary["rating_count"], count)

    def test_public_summary_uses_approved_reviews_only(self):
        self.db.add_all([
            CommunitySubmission(kind="comment", status="approved", user_id=1, attraction_id=self.attraction.id, content="Прекрасное место.", rating=5),
            CommunitySubmission(kind="comment", status="approved", user_id=2, attraction_id=self.attraction.id, content="Красивый вид.", rating=4),
            CommunitySubmission(kind="comment", status="approved", user_id=3, attraction_id=self.attraction.id, content="Старый отзыв без оценки."),
            CommunitySubmission(kind="comment", status="pending", user_id=4, attraction_id=self.attraction.id, content="Ещё проверяется.", rating=1),
        ])
        self.db.commit()

        response = self.client.get(f"/attractions/{self.attraction.id}/reviews")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["average_rating"], 4.5)
        page = self.client.get(f"/attractions/{self.attraction.id}/reviews?limit=1&offset=1").json()
        self.assertEqual(page["total"], 3)
        self.assertEqual(page["reviews"], response.json()["reviews"][1:2])
        self.assertEqual(page["average_rating"], 4.5)
        self.assertEqual(response.json()["rating_count"], 2)
        self.assertEqual(len(response.json()["reviews"]), 3)

    def test_user_can_submit_only_one_rated_review_per_attraction(self):
        payload = {"attraction_id": self.attraction.id, "content": "Понравились виды и тропа.", "rating": 5}
        first = self.client.post("/submissions/comments", json=payload)
        duplicate = self.client.post("/submissions/comments", json=payload)

        self.assertEqual(first.status_code, 201)
        self.assertEqual(first.json()["rating"], 5)
        self.assertEqual(duplicate.status_code, 409)

    def test_user_can_update_their_review_and_it_returns_to_moderation(self):
        review = CommunitySubmission(
            kind="comment",
            status="approved",
            user_id=self.user_id,
            attraction_id=self.attraction.id,
            content="Исходный отзыв.",
            rating=3,
            admin_note="Опубликовано.",
            moderated_by_user_id=2,
        )
        self.db.add(review)
        self.db.commit()

        response = self.client.patch(
            f"/submissions/comments/{review.id}",
            json={"content": "Обновлённый отзыв о поездке.", "rating": 5},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["content"], "Обновлённый отзыв о поездке.")
        self.assertEqual(response.json()["rating"], 5)
        self.assertEqual(response.json()["status"], "pending")
        self.assertIsNone(response.json()["admin_note"])
        self.assertIsNone(response.json()["moderated_by_user_id"])

    def test_user_can_read_and_delete_their_review(self):
        review = CommunitySubmission(
            kind="comment",
            status="pending",
            user_id=self.user_id,
            attraction_id=self.attraction.id,
            content="Отзыв участника.",
            rating=4,
        )
        self.db.add(review)
        self.db.commit()

        own_review = self.client.get(f"/submissions/comments/mine/{self.attraction.id}")
        deleted = self.client.delete(f"/submissions/comments/{review.id}")
        missing = self.client.get(f"/submissions/comments/mine/{self.attraction.id}")

        self.assertEqual(own_review.status_code, 200)
        self.assertEqual(own_review.json()["id"], review.id)
        self.assertEqual(deleted.status_code, 204)
        self.assertIsNone(missing.json())

    def test_users_cannot_edit_or_delete_another_users_review(self):
        review = CommunitySubmission(
            kind="comment",
            status="pending",
            user_id=999,
            attraction_id=self.attraction.id,
            content="Чужой отзыв.",
            rating=4,
        )
        self.db.add(review)
        self.db.commit()

        update = self.client.patch(
            f"/submissions/comments/{review.id}",
            json={"content": "Подмена отзыва.", "rating": 1},
        )
        delete = self.client.delete(f"/submissions/comments/{review.id}")

        self.assertEqual(update.status_code, 404)
        self.assertEqual(delete.status_code, 404)


if __name__ == "__main__":
    unittest.main()
