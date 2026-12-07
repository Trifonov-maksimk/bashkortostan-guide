import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database import Base
from app.main import forgot_password, reset_password
from app.models import AuthSession, PasswordResetToken, User
from app.schemas import EmailResendRequest, PasswordResetRequest
from app.security import hash_password, verify_password


class PasswordResetTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.user = User(
            username="traveler",
            email="traveler@example.com",
            password_hash=hash_password("OldPassword123!"),
            email_verified=True,
        )
        self.db.add(self.user)
        self.db.flush()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    @patch("app.main.send_password_reset_email")
    def test_forgot_password_returns_same_message_for_unknown_email(self, send_email):
        existing = forgot_password(EmailResendRequest(email="traveler@example.com"), self.db)
        missing = forgot_password(EmailResendRequest(email="nobody@example.com"), self.db)

        self.assertEqual(existing, missing)
        self.assertIsNotNone(self.db.scalar(select(PasswordResetToken)))
        send_email.assert_called_once()

    @patch("app.main.send_password_reset_email")
    def test_reset_uses_token_once_and_revokes_sessions(self, send_email):
        result = forgot_password(EmailResendRequest(email="traveler@example.com"), self.db)
        self.assertIn("отправлена", result["message"])
        reset_url = send_email.call_args.args[1]
        token = parse_qs(urlsplit(reset_url).query)["token"][0]
        self.assertEqual(len(token), 43)

        session = AuthSession(
            token_hash="a" * 64,
            user_id=self.user.id,
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=10),
        )
        self.db.add(session)
        self.db.commit()

        changed = reset_password(
            PasswordResetRequest(token=token, new_password="NewStrongPassword456!"),
            self.db,
        )
        self.assertIn("обновлён", changed["message"])
        self.db.refresh(self.user)
        self.db.refresh(session)
        self.assertTrue(verify_password("NewStrongPassword456!", self.user.password_hash))
        self.assertIsNotNone(session.revoked_at)

        with self.assertRaises(HTTPException) as raised:
            reset_password(
                PasswordResetRequest(token=token, new_password="AnotherStrongPassword789!"),
                self.db,
            )
        self.assertEqual(raised.exception.status_code, 400)

    @patch("app.main.send_password_reset_email")
    def test_expired_reset_link_is_rejected(self, send_email):
        forgot_password(EmailResendRequest(email="traveler@example.com"), self.db)
        token = parse_qs(urlsplit(send_email.call_args.args[1]).query)["token"][0]
        stored = self.db.scalar(select(PasswordResetToken))
        stored.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        self.db.commit()

        with self.assertRaises(HTTPException) as raised:
            reset_password(
                PasswordResetRequest(token=token, new_password="NewStrongPassword456!"),
                self.db,
            )
        self.assertEqual(raised.exception.status_code, 400)
        self.assertTrue(verify_password("OldPassword123!", self.user.password_hash))


if __name__ == "__main__":
    unittest.main()
