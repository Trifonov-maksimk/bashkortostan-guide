import os
import unittest
import secrets
from http.cookies import SimpleCookie

os.environ.setdefault("DATABASE_URL", "sqlite://")
os.environ.setdefault("SECRET_KEY", secrets.token_urlsafe(48))

from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from starlette.requests import Request
from starlette.responses import Response

from app.database import Base
from app.dependencies import get_current_user
from app.main import (
    create_or_get_vk_user,
    get_admin_user_profile,
    list_users_for_admin,
    logout,
    set_session_cookie,
)
from app.models import AuthSession, ExternalIdentity, User


class AuthPersistenceTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def request_with_cookie(self, token: str) -> Request:
        return Request(
            {
                "type": "http",
                "asgi": {"version": "3.0"},
                "http_version": "1.1",
                "method": "GET",
                "scheme": "http",
                "path": "/users/me",
                "raw_path": b"/users/me",
                "query_string": b"",
                "headers": [
                    (b"host", b"localhost"),
                    (b"cookie", f"bashkortostan_session={token}".encode()),
                ],
                "server": ("localhost", 80),
                "client": ("localhost", 1234),
            }
        )

    def test_vk_identity_reuses_the_existing_local_user(self):
        profile = {"user_id": "2468", "first_name": "Айгуль", "last_name": "Юсупова"}
        first = create_or_get_vk_user(self.db, profile, 2468)
        self.db.commit()
        second = create_or_get_vk_user(self.db, profile, 2468)

        self.assertEqual(first.id, second.id)
        self.assertEqual(first.display_name, "Айгуль Юсупова")
        self.assertEqual(
            self.db.scalar(select(ExternalIdentity).where(ExternalIdentity.subject == "2468")).user_id,
            first.id,
        )

    def test_vk_email_collision_does_not_link_another_account(self):
        existing = User(
            username="local-user",
            email="traveler@example.com",
            password_hash="already-hashed",
        )
        self.db.add(existing)
        self.db.flush()

        vk_user = create_or_get_vk_user(
            self.db,
            {"user_id": "1357", "email": "traveler@example.com"},
            1357,
        )

        self.assertNotEqual(existing.id, vk_user.id)
        self.assertIsNone(vk_user.email)

    def test_profile_edits_cannot_grant_admin(self):
        from app.main import update_profile
        from app.schemas import ProfileUpdate
        from pydantic import ValidationError

        user = User(username="guest", password_hash="hash")
        self.db.add(user)
        self.db.flush()
        result = update_profile(ProfileUpdate(display_name="  Гость  "), user, self.db)
        self.assertEqual(result["display_name"], "Гость")
        for value in ("2gis", "navigator", "yandex", None):
            update_profile(ProfileUpdate(display_name="Гость", preferred_navigator=value), user, self.db)
            self.db.refresh(user)
            self.assertEqual(user.preferred_navigator, value)
            result = update_profile(ProfileUpdate(display_name="Гость"), user, self.db)
            self.assertEqual(result["preferred_navigator"], value)
        with self.assertRaises(ValueError):
            ProfileUpdate(display_name="Гость", preferred_navigator="https://example.org")
        with self.assertRaises(ValidationError):
            ProfileUpdate(display_name="Гость", is_admin=True)
        with self.assertRaises(ValidationError):
            ProfileUpdate(display_name="   ")

    def test_logout_revokes_bearer_for_the_same_session(self):
        from app.security import create_access_token
        from fastapi.security import HTTPAuthorizationCredentials

        user = User(username="guest", password_hash="hash")
        self.db.add(user)
        self.db.flush()
        sid = set_session_cookie(Response(), user.id, self.db)
        token = create_access_token(user.id, sid)
        credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
        request = Request({"type": "http", "headers": [(b"authorization", b"Bearer " + token.encode())]})
        self.assertEqual(get_current_user(request, credentials, self.db).id, user.id)
        logout(request, Response(), self.db)
        with self.assertRaises(HTTPException):
            get_current_user(request, credentials, self.db)

    def test_logout_revokes_the_server_side_session(self):
        user = User(username="session-user", email="session@example.com", password_hash="hash")
        self.db.add(user)
        self.db.flush()

        response = Response()
        set_session_cookie(response, user.id, self.db)
        cookie = SimpleCookie()
        cookie.load(response.headers["set-cookie"])
        token = cookie["bashkortostan_session"].value
        request = self.request_with_cookie(token)

        self.assertEqual(get_current_user(request, None, self.db).id, user.id)
        logout(request, Response(), self.db)

        with self.assertRaises(HTTPException) as raised:
            get_current_user(request, None, self.db)
        self.assertEqual(raised.exception.status_code, 401)
        stored_session = self.db.get(
            AuthSession,
            self.db.scalar(select(AuthSession.token_hash)),
        )
        self.assertIsNotNone(stored_session.revoked_at)

    def test_admin_can_list_and_open_a_participant_profile(self):
        admin = User(
            username="admin-user",
            email="admin@example.com",
            password_hash="hash",
            is_admin=True,
        )
        participant = User(
            username="participant",
            email="participant@example.com",
            password_hash="hash",
            display_name="Путешественник",
        )
        self.db.add_all([admin, participant])
        self.db.flush()

        users = list_users_for_admin(100, 0, admin, self.db)
        first_user_page = list_users_for_admin(1, 0, admin, self.db)
        profile = get_admin_user_profile(participant.id, admin, self.db)

        self.assertEqual({item["id"] for item in users}, {admin.id, participant.id})
        self.assertEqual(len(first_user_page), 1)
        self.assertEqual(profile["display_name"], "Путешественник")
        self.assertEqual(profile["email"], "participant@example.com")

if __name__ == "__main__":
    unittest.main()
