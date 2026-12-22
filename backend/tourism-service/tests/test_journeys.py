import os
import unittest
from datetime import timedelta

os.environ.setdefault("DATABASE_URL", "sqlite://")

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app import events
from app.database import Base
from app.journeys import Journal, Plan, record, save
from app.models import Journey


class JourneyTests(unittest.TestCase):
    def setUp(self):
        self.stop = dict(title="Прогулка", minutes=45, at="11:00", ticket=120.50,
                         point=dict(latitude=54.6, longitude=55.9))
        self.day = dict(time="09:00", stops=[self.stop])
        self.data = dict(name="Моя поездка", start="2025-12-31", people=2, mode="auto", budget=3500,
                         draft=False, days=[self.day, self.day], checklist=[dict(title="Фонарь", done=True)],
                         costs=dict(consumption=7.5, litre=61, room=1800, meals=300, other=200, fuel=0))

    def test_bounded_input(self):
        for change in [dict(days=[self.day] * 32), dict(days=[dict(self.day, time="25:00")]),
                       dict(days=[dict(self.day, stops=[self.stop] * 16)]),
                       dict(days=[dict(self.day, origin=dict(self.stop, place_id=1))]),
                       dict(checklist=[dict(title="   ", done=True)]),
                       dict(people=-1), dict(costs=dict(self.data["costs"], meals=-1))]:
            with self.subTest(keys=list(change)), self.assertRaises(ValidationError):
                Plan.model_validate({**self.data, **change})

    def test_roundtrip_and_manual_zero(self):
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            data = Plan.model_validate(self.data)
            saved = save(db, Journey(user_id=1), data)
            restored = Plan.model_validate(db.get(Journey, saved["id"]).plan)
            self.assertEqual(restored, data)
            self.assertEqual(restored.costs.fuel, 0)
            self.assertIsNone(restored.costs.tickets)
            self.assertEqual(saved["revision"], 1)

    def test_reject_future_journal_and_unrelated_visit(self):
        journal = Journal(revision=1, visits=[dict(day=0, place_id=5)])
        for start in [events.today(), events.today() - timedelta(days=7)]:
            plan = Plan.model_validate(dict(self.data, start=start))
            with self.assertRaises(HTTPException) as error:
                record(None, Journey(user_id=1, plan=plan.model_dump(mode="json")), journal, uid=1)
            self.assertEqual(error.exception.status_code, 422)
