"""Application settings loaded from environment variables."""

import re
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent
HOST_LABEL = r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?"
ORIGIN_PATTERN = re.compile(
    rf"https?://(?:{HOST_LABEL}(?:\.{HOST_LABEL})*\.?|\[[a-fA-F0-9:.]+\])(?::[0-9]+)?"
)


class Settings(BaseSettings):
    """Runtime configuration for the API."""

    app_name: str = "server_api"
    environment: str = "development"
    api_prefix: str = "/api"

    # Comma-separated list, e.g. "http://localhost:5173,https://app.example.com"
    cors_origins: str = "http://localhost:5173"

    database_url: str = "postgresql://postgres:postgres@localhost:5432/make_it_happen"
    session_expire_days: int = 7

    gemini_api_key: SecretStr = SecretStr("")
    ai_model: str = Field(default="gemini-3.5-flash-lite", min_length=1)
    ai_timeout_seconds: float = Field(default=30, gt=0, le=120)
    ai_max_output_tokens: int = Field(default=4096, ge=256, le=8192)
    ai_requests_per_window: int = Field(default=5, ge=1, le=100)
    ai_rate_window_seconds: int = Field(default=60, ge=1, le=86400)
    ai_rate_max_users: int = Field(default=10000, ge=1, le=100000)

    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )

    @property
    def cors_origin_list(self) -> list[str]:
        origins = []
        for entry in self.cors_origins.split(","):
            if not entry.strip():
                continue
            origin = entry.strip().rstrip("/")
            try:
                if not ORIGIN_PATTERN.fullmatch(origin):
                    raise ValueError
                # urlsplit validates bracketed IPs. Accessing port validates its range.
                urlsplit(origin).port
            except ValueError:
                raise ValueError(
                    "CORS_ORIGINS must contain exact HTTP(S) origins with optional ports."
                ) from None
            origins.append(origin)
        return origins

    @field_validator("database_url")
    @classmethod
    def _validate_database_url(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("DATABASE_URL must not be empty")
        # Render and some providers still hand out the legacy ``postgres://`` scheme.
        if value.startswith("postgres://"):
            value = "postgresql://" + value.removeprefix("postgres://")
        if not value.startswith("postgresql://"):
            raise ValueError("DATABASE_URL must be a PostgreSQL connection string")
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
