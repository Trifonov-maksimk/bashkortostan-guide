from fastapi import FastAPI, Depends, HTTPException, Query, status
import hashlib
import jwt
import logging
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

from fastapi import Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.responses import RedirectResponse

from app.database import get_db
from app.models import (
    AuthSession,
    EmailVerificationToken,
    PasswordResetToken,
    ExternalIdentity,
    User,
    VkAuthTransaction,
)
from app.schemas import (
    UserRegister,
    ProfileUpdate,
    UserLogin,
    EmailVerificationRequest,
    EmailResendRequest,
    PasswordChangeRequest,
    PasswordResetRequest,
    AdminRoleUpdate,
    AdminUserResponse,
    AuthMessageResponse,
    UserResponse,
    TokenResponse,
)
from app.security import (
    hash_password,
    verify_password,
    create_access_token,
    decode_access_token,
)
from app.dependencies import get_current_user
from app.email_service import EmailDeliveryError, send_password_reset_email, send_verification_email
from app.vk_oauth import (
    VK_ID_CLIENT_ID,
    VkProviderError,
    build_authorization_url,
    create_pkce_pair,
    create_state,
    exchange_authorization_code,
    fetch_vk_user,
)


app = FastAPI(
    title="User Service",
    description="Сервис пользователей туристического путеводителя по Башкортостану",
    version="1.0.0",
)
logger = logging.getLogger(__name__)

FRONTEND_ORIGIN = os.getenv("FRONTEND_ORIGIN", "http://localhost:5173").rstrip("/")
AUTH_COOKIE_NAME = "bashkortostan_session"
VK_STATE_COOKIE_NAME = "vk_oauth_state"
auth_cookie_secure_setting = os.getenv("AUTH_COOKIE_SECURE", "").strip().lower()
AUTH_COOKIE_SECURE = (
    auth_cookie_secure_setting in {"1", "true", "yes", "on"}
    if auth_cookie_secure_setting
    else FRONTEND_ORIGIN.startswith("https://")
)
AUTH_COOKIE_TTL_SECONDS = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "30")) * 60
VK_TRANSACTION_TTL_SECONDS = 600
EMAIL_VERIFICATION_TTL = timedelta(hours=24)
EMAIL_RESEND_INTERVAL = timedelta(minutes=1)
PASSWORD_RESET_TTL = timedelta(minutes=30)
PASSWORD_RESET_RESEND_INTERVAL = timedelta(minutes=1)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in (os.getenv("FRONTEND_ORIGINS") or FRONTEND_ORIGIN).split(",")
        if origin.strip()
    ],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Authorization", "Content-Type"],
)


def configured_admin_user_ids() -> set[int]:
    values = os.getenv("ADMIN_USER_IDS", "")
    admin_ids: set[int] = set()
    for value in values.split(","):
        try:
            user_id = int(value.strip())
        except ValueError:
            continue
        if user_id > 0:
            admin_ids.add(user_id)
    return admin_ids


def registered_admin_user_ids(db: Session) -> set[int]:
    admin_ids = set(db.scalars(select(User.id).where(User.is_admin.is_(True))).all())
    configured_ids = configured_admin_user_ids()
    if configured_ids:
        admin_ids.update(
            db.scalars(select(User.id).where(User.id.in_(configured_ids))).all()
        )
    return admin_ids


def is_admin_user(user: User) -> bool:
    return user.is_admin or user.id in configured_admin_user_ids()


def require_admin_user(user: User, db: Session) -> None:
    if user.id not in registered_admin_user_ids(db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Доступ только для администратора",
        )


def serialize_admin_user(user: User) -> dict:
    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "display_name": user.display_name,
        "is_admin": is_admin_user(user),
        "email_verified": user.email_verified,
        "created_at": user.created_at,
    }


def username_for_registration(db: Session, user_data: UserRegister) -> str:
    username_base = user_data.username or str(user_data.email).split("@", 1)[0]
    username_base = re.sub(r"[^\w.-]", "", username_base, flags=re.UNICODE)[:42]
    if len(username_base) < 3:
        username_base = "user-" + secrets.token_hex(4)
    username = username_base
    suffix = 2
    while db.scalar(select(User.id).where(User.username == username)) is not None:
        tail = f"-{suffix}"
        username = f"{username_base[:50 - len(tail)]}{tail}"
        suffix += 1
    return username


def create_password_account(
    db: Session,
    user_data: UserRegister,
    *,
    is_admin: bool = False,
) -> tuple[User, str]:
    if db.scalar(select(User.id).where(User.email == str(user_data.email))) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Аккаунт с таким email уже существует",
        )

    user = User(
        username=username_for_registration(db, user_data),
        email=str(user_data.email),
        password_hash=hash_password(user_data.password),
        display_name=user_data.display_name.strip() if user_data.display_name else None,
        email_verified=False,
        is_admin=is_admin,
    )
    db.add(user)
    db.flush()
    return user, create_email_verification(db, user)


def send_registration_verification(db: Session, user: User, verification_url: str) -> None:
    try:
        send_verification_email(user.email or "", verification_url)
    except EmailDeliveryError as exc:
        db.query(EmailVerificationToken).filter(
            EmailVerificationToken.user_id == user.id,
            EmailVerificationToken.used_at.is_(None),
        ).delete(synchronize_session=False)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Аккаунт создан, но письмо пока не отправлено. "
                "Проверьте почтовые настройки или запросите повторную отправку."
            ),
        ) from exc


def admin_setup_is_open(db: Session) -> bool:
    return os.getenv("ALLOW_ADMIN_SETUP", "").lower() == "true" and not registered_admin_user_ids(db)


def is_loopback_origin(origin: str | None) -> bool:
    if not origin:
        return False
    hostname = urlsplit(origin).hostname
    return hostname in {"localhost", "127.0.0.1", "::1"}


def set_session_cookie(response: Response, user_id: int, db: Session) -> str:
    token = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + timedelta(
        seconds=AUTH_COOKIE_TTL_SECONDS
    )
    session_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    db.add(
        AuthSession(
            token_hash=session_hash,
            user_id=user_id,
            expires_at=expires_at,
        )
    )
    db.commit()
    response.set_cookie(
        key=AUTH_COOKIE_NAME,
        value=token,
        max_age=AUTH_COOKIE_TTL_SECONDS,
        httponly=True,
        secure=AUTH_COOKIE_SECURE,
        samesite="lax",
        path="/",
    )
    return session_hash


def create_email_verification(db: Session, user: User) -> str:
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    db.query(EmailVerificationToken).filter(
        EmailVerificationToken.user_id == user.id,
        EmailVerificationToken.used_at.is_(None),
    ).delete(synchronize_session=False)
    db.add(
        EmailVerificationToken(
            token_hash=token_hash,
            user_id=user.id,
            expires_at=datetime.now(timezone.utc) + EMAIL_VERIFICATION_TTL,
        )
    )
    return f"{FRONTEND_ORIGIN}/verify-email?token={token}"


def send_verification_for_user(db: Session, user: User) -> None:
    verification_url = create_email_verification(db, user)
    db.commit()
    try:
        send_verification_email(user.email or "", verification_url)
    except EmailDeliveryError as exc:
        db.query(EmailVerificationToken).filter(
            EmailVerificationToken.user_id == user.id,
            EmailVerificationToken.used_at.is_(None),
        ).delete(synchronize_session=False)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Аккаунт создан, но письмо пока не отправлено. "
                "Проверьте почтовые настройки или запросите повторную отправку."
            ),
        ) from exc


def auth_result_redirect(result: str) -> RedirectResponse:
    response = RedirectResponse(f"{FRONTEND_ORIGIN}/?auth={result}", status_code=303)
    response.delete_cookie(
        key=VK_STATE_COOKIE_NAME,
        path="/auth/vk/callback",
        secure=AUTH_COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )
    return response


def create_or_get_vk_user(
    db: Session, provider_user: dict, token_user_id: object
) -> User:
    provider_id = str(provider_user.get("user_id") or token_user_id or "")
    if not provider_id or (token_user_id is not None and provider_id != str(token_user_id)):
        raise VkProviderError("VK ID returned inconsistent user identifiers")

    identity = db.scalar(
        select(ExternalIdentity).where(
            ExternalIdentity.provider == "vk",
            ExternalIdentity.subject == provider_id,
        )
    )
    if identity is not None:
        user = db.get(User, identity.user_id)
        if user is not None:
            return user
        raise VkProviderError("VK identity has no local user")

    email: str | None = None
    raw_email = provider_user.get("email")
    if isinstance(raw_email, str) and len(raw_email) <= 255:
        try:
            email = str(TypeAdapter(EmailStr).validate_python(raw_email))
        except ValidationError:
            email = None
        if email and db.scalar(select(User.id).where(User.email == email)) is not None:
            # Never auto-link an external identity by email alone.
            email = None

    username = f"vk_{provider_id}"
    if db.scalar(select(User.id).where(User.username == username)) is not None:
        username = f"vk_{secrets.token_hex(12)}"

    first_name = provider_user.get("first_name")
    last_name = provider_user.get("last_name")
    display_name = " ".join(
        value.strip()
        for value in (first_name, last_name)
        if isinstance(value, str) and value.strip()
    )[:150] or f"Путешественник {provider_id}"

    user = User(
        username=username,
        email=email,
        password_hash=None,
        display_name=display_name,
    )
    db.add(user)
    db.flush()
    db.add(
        ExternalIdentity(
            user_id=user.id,
            provider="vk",
            subject=provider_id,
        )
    )
    return user


@app.get("/")
def root():
    return {
        "service": "User Service",
        "message": "Сервис пользователей работает",
    }


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "service": "user-service",
    }


@app.get("/health/database")
def database_health(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(503, "Database connection failed") from exc

    return {
        "status": "healthy",
        "database": "connected",
        "service": "user-service",
    }


@app.post(
    "/auth/register",
    response_model=AuthMessageResponse,
    status_code=status.HTTP_201_CREATED,
)
def register(
    user_data: UserRegister,
    db: Session = Depends(get_db),
):
    try:
        user, verification_url = create_password_account(db, user_data)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Пользователь с такими данными уже существует",
        )

    send_registration_verification(db, user, verification_url)

    return {"message": "Письмо с подтверждением отправлено. Проверьте входящие и спам."}


@app.get("/auth/admin-setup-status")
def get_admin_setup_status(db: Session = Depends(get_db)):
    local_frontend = is_loopback_origin(FRONTEND_ORIGIN)
    return {"available": local_frontend and admin_setup_is_open(db)}


@app.post("/auth/bootstrap-admin", response_model=AuthMessageResponse, status_code=201)
def bootstrap_first_admin(
    user_data: UserRegister,
    request: Request,
    db: Session = Depends(get_db),
):
    if not is_loopback_origin(FRONTEND_ORIGIN) or not is_loopback_origin(
        request.headers.get("origin")
    ):
        raise HTTPException(status_code=404, detail="Первичная настройка недоступна")
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(14641001)"))
    if not admin_setup_is_open(db):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Первый администратор уже настроен",
        )

    try:
        user, verification_url = create_password_account(db, user_data, is_admin=True)
        db.commit()
    except (IntegrityError, HTTPException):
        db.rollback()
        raise

    send_registration_verification(db, user, verification_url)
    return {"message": "Заявка администратора создана. Подтвердите email из локального почтового ящика."}


@app.post("/auth/login", response_model=TokenResponse)
def login(
    login_data: UserLogin,
    response: Response,
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(
        User.email == login_data.email
    ).first()

    if not user or not user.password_hash or not verify_password(
        login_data.password,
        user.password_hash,
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный email или пароль",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Сначала подтвердите адрес электронной почты",
        )

    session_hash = set_session_cookie(response, user.id, db)
    access_token = create_access_token(user.id, session_hash)

    return {
        "access_token": access_token,
        "token_type": "bearer",
    }


@app.post("/auth/verify-email", response_model=AuthMessageResponse)
def verify_email(
    payload: EmailVerificationRequest,
    db: Session = Depends(get_db),
):
    token_hash = hashlib.sha256(payload.token.encode("utf-8")).hexdigest()
    verification = db.get(EmailVerificationToken, token_hash)
    now = datetime.now(timezone.utc)
    if verification is None or verification.used_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ссылка недействительна или уже использована",
        )

    expires_at = verification.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Срок действия ссылки истёк. Запросите новое письмо.",
        )

    user = db.get(User, verification.user_id)
    if user is None:
        raise HTTPException(status_code=400, detail="Аккаунт для подтверждения не найден")

    user.email_verified = True
    verification.used_at = now
    db.commit()
    return {"message": "Адрес электронной почты подтверждён. Теперь можно войти."}


@app.post("/auth/resend-verification", response_model=AuthMessageResponse)
def resend_verification(
    payload: EmailResendRequest,
    db: Session = Depends(get_db),
):
    generic_message = "Если для этого email есть неподтверждённый аккаунт, письмо отправлено."
    user = db.scalar(select(User).where(User.email == str(payload.email)))
    if user is None or user.email_verified or not user.password_hash:
        return {"message": generic_message}

    latest = db.scalar(
        select(EmailVerificationToken)
        .where(EmailVerificationToken.user_id == user.id)
        .order_by(EmailVerificationToken.created_at.desc())
        .limit(1)
    )
    if latest is not None:
        created_at = latest.created_at
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        if created_at + EMAIL_RESEND_INTERVAL > datetime.now(timezone.utc):
            return {"message": generic_message}

    try:
        send_verification_for_user(db, user)
    except EmailDeliveryError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Письмо пока не отправлено. Проверьте почтовые настройки и попробуйте позже.",
        ) from exc
    return {"message": generic_message}


@app.post("/auth/forgot-password", response_model=AuthMessageResponse)
def forgot_password(
    payload: EmailResendRequest,
    db: Session = Depends(get_db),
):
    generic_message = "Если для этого email есть аккаунт, инструкция по восстановлению отправлена."
    user = db.scalar(select(User).where(User.email == str(payload.email)))
    if user is None or not user.email_verified or not user.password_hash:
        return {"message": generic_message}

    latest = db.scalar(
        select(PasswordResetToken)
        .where(PasswordResetToken.user_id == user.id)
        .order_by(PasswordResetToken.created_at.desc())
        .limit(1)
    )
    if latest is not None:
        created_at = latest.created_at
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        if created_at + PASSWORD_RESET_RESEND_INTERVAL > datetime.now(timezone.utc):
            return {"message": generic_message}

    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == user.id,
        PasswordResetToken.used_at.is_(None),
    ).delete(synchronize_session=False)
    db.add(
        PasswordResetToken(
            token_hash=token_hash,
            user_id=user.id,
            expires_at=datetime.now(timezone.utc) + PASSWORD_RESET_TTL,
        )
    )
    db.commit()
    reset_url = f"{FRONTEND_ORIGIN}/reset-password?token={token}"
    try:
        send_password_reset_email(user.email or "", reset_url)
    except EmailDeliveryError:
        logger.warning("Password reset email delivery failed")
        db.query(PasswordResetToken).filter(
            PasswordResetToken.token_hash == token_hash,
            PasswordResetToken.used_at.is_(None),
        ).delete(synchronize_session=False)
        db.commit()
    return {"message": generic_message}


@app.post("/auth/reset-password", response_model=AuthMessageResponse)
def reset_password(
    payload: PasswordResetRequest,
    db: Session = Depends(get_db),
):
    token_hash = hashlib.sha256(payload.token.encode("utf-8")).hexdigest()
    reset_token = db.get(PasswordResetToken, token_hash)
    now = datetime.now(timezone.utc)
    expires_at = reset_token.expires_at if reset_token is not None else None
    if expires_at is not None and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if (
        reset_token is None
        or reset_token.used_at is not None
        or expires_at is None
        or expires_at <= now
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ссылка недействительна или срок её действия истёк. Запросите новую.",
        )

    user = db.get(User, reset_token.user_id)
    if user is None or not user.password_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ссылка недействительна или срок её действия истёк. Запросите новую.",
        )

    claimed = db.query(PasswordResetToken).filter(
        PasswordResetToken.token_hash == token_hash,
        PasswordResetToken.used_at.is_(None),
    ).update({PasswordResetToken.used_at: now}, synchronize_session=False)
    if claimed != 1:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ссылка недействительна или срок её действия истёк. Запросите новую.",
        )

    user.password_hash = hash_password(payload.new_password)
    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == user.id,
        PasswordResetToken.token_hash != token_hash,
        PasswordResetToken.used_at.is_(None),
    ).update({PasswordResetToken.used_at: now}, synchronize_session=False)
    db.query(AuthSession).filter(
        AuthSession.user_id == user.id,
        AuthSession.revoked_at.is_(None),
    ).update({AuthSession.revoked_at: now}, synchronize_session=False)
    db.commit()
    return {"message": "Пароль обновлён. Войдите с новым паролем."}


@app.get("/auth/vk/start", include_in_schema=False)
def vk_login_start(db: Session = Depends(get_db)):
    if not VK_ID_CLIENT_ID:
        return auth_result_redirect("unconfigured")

    state = create_state()
    verifier, challenge = create_pkce_pair()
    now = datetime.now(timezone.utc)
    db.query(VkAuthTransaction).filter(
        VkAuthTransaction.expires_at < now
    ).delete(synchronize_session=False)
    db.add(
        VkAuthTransaction(
            state=state,
            code_verifier=verifier,
            expires_at=now + timedelta(seconds=VK_TRANSACTION_TTL_SECONDS),
        )
    )
    db.commit()
    redirect = RedirectResponse(build_authorization_url(state, challenge), status_code=302)
    redirect.set_cookie(
        key=VK_STATE_COOKIE_NAME,
        value=state,
        max_age=VK_TRANSACTION_TTL_SECONDS,
        httponly=True,
        secure=AUTH_COOKIE_SECURE,
        samesite="lax",
        path="/auth/vk/callback",
    )
    return redirect


@app.get("/auth/vk/callback", include_in_schema=False)
def vk_login_callback(
    request: Request,
    code: str | None = None,
    device_id: str | None = None,
    state: str | None = None,
    error: str | None = None,
    db: Session = Depends(get_db),
):
    if not state or not state.isascii() or len(state) > 128:
        return auth_result_redirect("error")
    browser_state = request.cookies.get(VK_STATE_COOKIE_NAME)
    if not browser_state or not browser_state.isascii() or not secrets.compare_digest(browser_state, state):
        return auth_result_redirect("error")

    transaction = db.get(VkAuthTransaction, state, with_for_update=True)
    if transaction is None:
        return auth_result_redirect("error")

    now = datetime.now(timezone.utc)
    expires_at = transaction.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < now:
        db.delete(transaction)
        db.commit()
        return auth_result_redirect("error")

    verifier = transaction.code_verifier
    db.delete(transaction)
    db.commit()

    if error or not code or not device_id:
        return auth_result_redirect("error")

    try:
        tokens = exchange_authorization_code(
            code=code,
            device_id=device_id,
            state=state,
            verifier=verifier,
        )
        if tokens.get("state") != state or not tokens.get("access_token"):
            raise VkProviderError("VK ID response did not match the login request")

        provider_user = fetch_vk_user(str(tokens["access_token"]))
        user = create_or_get_vk_user(db, provider_user, tokens.get("user_id"))
        db.commit()
        db.refresh(user)
    except VkProviderError:
        db.rollback()
        return auth_result_redirect("error")
    except IntegrityError:
        db.rollback()
        provider_id = str(
            provider_user.get("user_id") or tokens.get("user_id")
        )
        identity = db.scalar(
            select(ExternalIdentity).where(
                ExternalIdentity.provider == "vk",
                ExternalIdentity.subject == provider_id,
            )
        )
        user = db.get(User, identity.user_id) if identity else None
        if user is None:
            return auth_result_redirect("error")

    redirect = auth_result_redirect("success")
    set_session_cookie(redirect, user.id, db)
    return redirect


@app.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    token = request.cookies.get(AUTH_COOKIE_NAME)
    hashes = {hashlib.sha256(token.encode()).hexdigest()} if token else set()
    scheme, _, bearer = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() == "bearer":
        try:
            hashes.add(decode_access_token(bearer)["sid"])
        except (jwt.InvalidTokenError, KeyError, TypeError):
            pass
    if hashes:
        db.query(AuthSession).filter(
            AuthSession.token_hash.in_(hashes), AuthSession.revoked_at.is_(None)
        ).update({AuthSession.revoked_at: datetime.now(timezone.utc)}, synchronize_session=False)
        db.commit()
    response.status_code = status.HTTP_204_NO_CONTENT
    response.delete_cookie(
        key=AUTH_COOKIE_NAME,
        path="/",
        secure=AUTH_COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )
    return response


@app.post("/auth/change-password", response_model=AuthMessageResponse)
def change_password(
    payload: PasswordChangeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not current_user.password_hash or not verify_password(
        payload.current_password, current_user.password_hash
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Текущий пароль указан неверно",
        )
    if verify_password(payload.new_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Новый пароль должен отличаться от текущего",
        )

    current_user.password_hash = hash_password(payload.new_password)
    now = datetime.now(timezone.utc)
    session_token = request.cookies.get(AUTH_COOKIE_NAME)
    sessions = db.query(AuthSession).filter(
        AuthSession.user_id == current_user.id,
        AuthSession.revoked_at.is_(None),
    )
    if session_token:
        current_session_hash = hashlib.sha256(session_token.encode("utf-8")).hexdigest()
        sessions = sessions.filter(AuthSession.token_hash != current_session_hash)
    sessions.update({AuthSession.revoked_at: now}, synchronize_session=False)
    db.commit()
    return {"message": "Пароль обновлён. Остальные активные сеансы завершены."}


@app.patch("/users/me", response_model=UserResponse)
def update_profile(
    payload: ProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.display_name = payload.display_name
    if "preferred_navigator" in payload.model_fields_set:
        current_user.preferred_navigator = payload.preferred_navigator
    db.commit()
    return get_my_profile(current_user)


@app.get("/users/me", response_model=UserResponse)
def get_my_profile(
    current_user: User = Depends(get_current_user),
):
    return {
        "preferred_navigator": current_user.preferred_navigator,
        "id": current_user.id,
        "username": current_user.username,
        "email": current_user.email,
        "display_name": current_user.display_name,
        "created_at": current_user.created_at,
        "is_admin": is_admin_user(current_user),
        "email_verified": current_user.email_verified,
    }


@app.get("/admin/users", response_model=list[AdminUserResponse])
def list_users_for_admin(
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_admin_user(current_user, db)
    users = db.scalars(
        select(User).order_by(User.created_at.desc()).limit(limit).offset(offset)
    ).all()
    return [serialize_admin_user(user) for user in users]


@app.get("/admin/users/{user_id}", response_model=AdminUserResponse)
def get_admin_user_profile(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_admin_user(current_user, db)
    target_user = db.get(User, user_id)
    if target_user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пользователь не найден")
    return serialize_admin_user(target_user)


@app.patch("/admin/users/{user_id}/role", response_model=AdminUserResponse)
def update_user_admin_role(
    user_id: int,
    payload: AdminRoleUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_admin_user(current_user, db)
    target_user = db.get(User, user_id)
    if target_user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пользователь не найден")

    configured_ids = configured_admin_user_ids()
    if not payload.is_admin and user_id in configured_ids:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Снимите роль из ADMIN_USER_IDS в настройках сервиса",
        )
    if not payload.is_admin and user_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нельзя снять роль с текущего администратора",
        )
    if not payload.is_admin and target_user.is_admin and len(registered_admin_user_ids(db)) <= 1:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нельзя снять роль с последнего администратора",
        )

    target_user.is_admin = payload.is_admin
    db.commit()
    db.refresh(target_user)
    return target_user
