import os
import unittest

os.environ.setdefault("DATABASE_URL", "sqlite://")

from pydantic import ValidationError
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.database import Base
from app.events import EventData
from app.models import Event, Region
from scripts.load_events import load_events


class EventTests(unittest.TestCase):
    def test_schedule(self):
        data = dict(name="Фестиваль", category="festival", venue="Уфа", region_id=1,
                    description="Концерт на площади", start_date="2027-01-04", end_date="2027-01-04",
                    checked="2026-12-22", source="https://example.org")
        self.assertEqual(EventData(**data).status, "draft")
        for change in (dict(closed_days=[0]), dict(closed_days=[7]), dict(start_time="19:00:00Z"),
                       dict(start_time="17:01:11"), dict(end_date="2026-12-25"), dict(source="javascript:void(0)")):
            with self.subTest(change=change), self.assertRaises(ValidationError):
                EventData(**dict(data, **change))

    def test_import_respects_editor_and_missing_venues(self):
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        with Session(engine, autoflush=False) as db:
            db.add(Region(name="г. Уфа", region_type="город"))
            db.flush()
            self.assertEqual(load_events(db), 1)
            item = db.scalar(select(Event))
            item.status = "draft"
            db.commit()
            self.assertEqual(load_events(db), 0)
            self.assertEqual(db.scalar(select(Event)).status, "draft")
