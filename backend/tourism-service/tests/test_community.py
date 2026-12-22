import os
import unittest
from datetime import datetime, timedelta, timezone

os.environ.setdefault("DATABASE_URL", "sqlite://")

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import journeys
from app.community import ProfileInput, StoryInput
from app.companions import Grant
from app.database import Base, get_db
from app.models import Journey, JourneyAccess


class CommunityTests(unittest.TestCase):
    def test_public_input_is_explicit(self):
        for model, data in [
            (ProfileInput, dict(name="Автор")),
            (ProfileInput, dict(name="Автор", public="false")),
            (ProfileInput, dict(name="Автор", public=True, email="private")),
            (StoryInput, dict(body="  ")),
            (StoryInput, dict(body="Рассказ", photos=["private"])),
            (StoryInput, dict(body="Рассказ", notes="private")),
            (Grant, dict(role="owner")),
        ]:
            with self.subTest(model=model), self.assertRaises(ValidationError):
                model.model_validate(data)

    def test_expired_invitation_does_not_grant_or_terminate_access(self):
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            db.add(Journey(id=1, user_id=1, plan={}))
            db.commit()

        def session():
            with Session(engine) as db:
                yield db

        app = FastAPI()
        user = dict(id=1)
        app.include_router(journeys.router(lambda: user, lambda: None))
        app.dependency_overrides[get_db] = session
        path = "/journeys/1/members"
        with TestClient(app) as client:
            first, second = [client.post(path, json={"role": "viewer"}).raise_for_status().json()
                             for _ in range(2)]
            user["id"] = 2
            client.post("/journeys/access/join", json=dict(token=first["token"], alias="Турист")).raise_for_status()
            with Session(engine) as db:
                for invite in (first, second):
                    db.get(JourneyAccess, invite["id"]).expires = datetime.now(timezone.utc) - timedelta(days=1)
                db.commit()
            self.assertEqual(client.get("/journeys/1").json()["role"], "viewer")
            user["id"] = 3
            response = client.post("/journeys/access/join", json=dict(token=second["token"], alias="Гость"))
            self.assertEqual(response.status_code, 404)
            self.assertEqual(client.get("/journeys/1").status_code, 404)
            user["id"] = 1
            self.assertEqual([m["id"] for m in client.get(path).json()], [first["id"]])
