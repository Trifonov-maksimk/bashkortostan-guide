import os
import unittest

os.environ.setdefault("DATABASE_URL", "sqlite://")

from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database import Base
from app.main import get_user_submissions_for_admin
from app.models import Category, CommunitySubmission, Region


class AdminUserSubmissionTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.category = Category(name="Природа", slug="nature")
        self.region = Region(name="Учалинский район", region_type="район")
        self.db.add_all([self.category, self.region])
        self.db.flush()
        self.db.add_all([
            CommunitySubmission(
                kind="comment",
                status="approved",
                user_id=42,
                content="Понравился вид на горы.",
            ),
            CommunitySubmission(
                kind="comment",
                status="rejected",
                user_id=42,
                content="Комментарий участника.",
            ),
            CommunitySubmission(
                kind="place_suggestion",
                status="pending",
                user_id=42,
                name="Новая точка",
                content="Место у озера.",
                category_id=self.category.id,
                region_id=self.region.id,
                latitude=54.0,
                longitude=58.0,
            ),
            CommunitySubmission(
                kind="comment",
                status="approved",
                user_id=99,
                content="Другой участник.",
            ),
        ])
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_admin_can_read_all_comment_statuses_for_one_user(self):
        result = get_user_submissions_for_admin(
            user_id=42,
            kind="comment",
            submission_status="all",
            limit=100,
            offset=0,
            db=self.db,
            admin={"is_admin": True},
        )

        self.assertEqual(len(result), 2)
        self.assertEqual({item.status for item in result}, {"approved", "rejected"})
        self.assertTrue(all(item.user_id == 42 for item in result))


if __name__ == "__main__":
    unittest.main()
