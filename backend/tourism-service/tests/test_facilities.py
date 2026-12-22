import json
import os
import unittest

os.environ.setdefault("DATABASE_URL", "sqlite://")

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.database import Base
from app.models import Facility, Region
from scripts.load_facilities import SNAPSHOT, load_facilities


class FacilityTests(unittest.TestCase):
    def test_snapshot_and_editor_changes(self):
        snapshot = json.loads(SNAPSHOT.read_text("utf-8"))
        rows = snapshot["items"]
        self.assertIn("ODbL", snapshot["credit"])
        self.assertEqual(len(rows), len({r["osm"] for r in rows}))
        self.assertEqual(len(rows), len({(r["kind"], r["latitude"], r["longitude"]) for r in rows}))
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        with Session(engine, autoflush=False) as db:
            for key in {r["region"] for r in rows}:
                db.add(Region(name=key, map_key=key))
            db.flush()
            self.assertEqual(load_facilities(db), len(rows))
            item = db.scalar(select(Facility))
            item.active = False
            item.name = "Правка редактора"
            db.commit()
            self.assertEqual(load_facilities(db), 0)
            self.assertEqual(item.name, "Правка редактора")
            self.assertFalse(item.active)
