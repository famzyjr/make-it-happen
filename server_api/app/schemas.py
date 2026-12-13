"""Pydantic request and response models."""

import re

from pydantic import BaseModel, Field, field_validator
from pydantic_core import PydanticCustomError

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
UPPERCASE_PATTERN = re.compile(r"[A-Z]")
NUMBER_PATTERN = re.compile(r"[0-9]")


def normalize_email(value: str) -> str:
    return value.strip().lower()


def reject_nul(value: object) -> object:
    if isinstance(value, str) and "\x00" in value:
        raise PydanticCustomError("nul_character", "NUL characters are not allowed")
    return value


class UserPublic(BaseModel):
    id: int
    name: str
    email: str
    created_at: str


class RegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("name", mode="before")
    @classmethod
    def trim_name(cls, value: object) -> object:
        value = reject_nul(value)
        return value.strip() if isinstance(value, str) else value

    @field_validator("email", mode="before")
    @classmethod
    def normalize_registration_email(cls, value: object) -> object:
        value = reject_nul(value)
        return normalize_email(value) if isinstance(value, str) else value

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        if not EMAIL_PATTERN.fullmatch(value):
            raise PydanticCustomError("email_format", "Enter a valid email address")
        return value

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        if not UPPERCASE_PATTERN.search(value):
            raise PydanticCustomError("password_uppercase", "Password must include at least one uppercase letter")
        if not NUMBER_PATTERN.search(value):
            raise PydanticCustomError("password_digit", "Password must include at least one number")
        return value


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email", mode="before")
    @classmethod
    def normalize_login_email(cls, value: object) -> object:
        value = reject_nul(value)
        return normalize_email(value) if isinstance(value, str) else value


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserPublic
