import hashlib
from datetime import datetime, timezone

import jwt

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import AuthSession, User
from app.security import decode_access_token


bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    user_id = None
    if credentials:
        try:
            payload = decode_access_token(credentials.credentials)
            user_id = int(payload["sub"])
            session_hash = payload["sid"]
        except (jwt.InvalidTokenError, KeyError, TypeError, ValueError):
            raise HTTPException(401, "Недействительный токен авторизации",
                                headers={"WWW-Authenticate": "Bearer"})
    else:
        token = request.cookies.get("bashkortostan_session")
        if not token:
            raise HTTPException(401, "Требуется авторизация", headers={"WWW-Authenticate": "Bearer"})
        session_hash = hashlib.sha256(token.encode()).hexdigest()

    session = db.get(AuthSession, session_hash)
    expires_at = session.expires_at if session else None
    if expires_at is not None and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if (
        session is None or session.revoked_at is not None or expires_at is None
        or expires_at <= datetime.now(timezone.utc)
        or (user_id is not None and session.user_id != user_id)
    ):
        raise HTTPException(401, "Сессия истекла или завершена")

    user = db.get(User, session.user_id)
    if user is None:
        raise HTTPException(401, "Пользователь не найден")
    return user
