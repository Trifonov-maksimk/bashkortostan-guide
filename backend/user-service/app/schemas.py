from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


def password_strength_score(password: str) -> int:
    score = sum((
        len(password) >= 10,
        len(password) >= 14,
        any(char.islower() for char in password),
        any(char.isupper() for char in password),
        any(char.isdigit() for char in password),
        any(not char.isalnum() for char in password),
    ))
    return score


class UserRegister(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)
    username: str | None = Field(default=None, min_length=3, max_length=50)
    display_name: str | None = Field(default=None, min_length=1, max_length=150)

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, password: str) -> str:
        classes = sum((
            any(char.islower() for char in password),
            any(char.isupper() for char in password),
            any(char.isdigit() for char in password),
            any(not char.isalnum() for char in password),
        ))
        if len(password) < 10 or classes < 3 or password_strength_score(password) < 4:
            raise ValueError(
                "Пароль должен быть не короче 10 символов и включать 3 из 4 типов: "
                "строчные, заглавные буквы, цифры и специальные знаки"
            )
        return password


Navigator = Literal["2gis", "yandex", "navigator"]


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    display_name: str = Field(min_length=1, max_length=150)
    preferred_navigator: Navigator | None = None


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class EmailVerificationRequest(BaseModel):
    token: str = Field(min_length=32, max_length=200)


class EmailResendRequest(BaseModel):
    email: EmailStr


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=10, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_new_password_strength(cls, password: str) -> str:
        classes = sum((
            any(char.islower() for char in password),
            any(char.isupper() for char in password),
            any(char.isdigit() for char in password),
            any(not char.isalnum() for char in password),
        ))
        if len(password) < 10 or classes < 3 or password_strength_score(password) < 4:
            raise ValueError(
                "Новый пароль должен быть не короче 10 символов и включать 3 из 4 типов: "
                "строчные, заглавные буквы, цифры и специальные знаки"
            )
        return password


class PasswordResetRequest(BaseModel):
    token: str = Field(min_length=32, max_length=200)
    new_password: str = Field(min_length=10, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_new_password_strength(cls, password: str) -> str:
        classes = sum((
            any(char.islower() for char in password),
            any(char.isupper() for char in password),
            any(char.isdigit() for char in password),
            any(not char.isalnum() for char in password),
        ))
        if len(password) < 10 or classes < 3 or password_strength_score(password) < 4:
            raise ValueError(
                "Новый пароль должен быть не короче 10 символов и включать 3 из 4 типов: "
                "строчные, заглавные буквы, цифры и специальные знаки"
            )
        return password


class AdminRoleUpdate(BaseModel):
    is_admin: bool


class AdminUserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    email: EmailStr | None
    display_name: str | None = None
    is_admin: bool
    email_verified: bool
    created_at: datetime


class AuthMessageResponse(BaseModel):
    message: str


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    preferred_navigator: Navigator | None = None
    id: int
    username: str
    email: EmailStr | None
    display_name: str | None = None
    created_at: datetime
    is_admin: bool = False
    email_verified: bool = True


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
