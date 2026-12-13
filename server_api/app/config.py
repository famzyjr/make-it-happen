"""Application settings loaded from environment variables."""

import ipaddress
import re
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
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

    auth_login_ip_limit: int = Field(default=20, ge=1, le=10000)
    auth_login_ip_email_limit: int = Field(default=10, ge=1, le=10000)
    auth_login_email_limit: int = Field(default=50, ge=1, le=10000)
    auth_login_window_seconds: int = Field(default=900, ge=1, le=86400)
    auth_register_ip_limit: int = Field(default=10, ge=1, le=10000)
    auth_register_email_limit: int = Field(default=3, ge=1, le=10000)
    auth_register_window_seconds: int = Field(default=3600, ge=1, le=86400)
    auth_rate_limit_max_rows: int = Field(default=100000, ge=1000, le=10000000)
    auth_rate_limit_hmac_key: SecretStr = SecretStr("")
    trusted_proxy_cidrs: str = ""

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

    @field_validator("trusted_proxy_cidrs")
    @classmethod
    def _validate_trusted_proxy_cidrs(cls, value: str) -> str:
        entries = [entry.strip() for entry in value.split(",") if entry.strip()]
        try:
            parsed = [ipaddress.ip_network(entry, strict=False) for entry in entries]
            if any(network.prefixlen == 0 for network in parsed):
                raise ValueError
            networks = [str(network) for network in parsed]
        except ValueError:
            raise ValueError(
                "TRUSTED_PROXY_CIDRS must contain specific IP addresses or CIDRs, not a blanket range."
            ) from None
        return ",".join(networks)

    @model_validator(mode="after")
    def _validate_auth_security_configuration(self):
        secret = self.auth_rate_limit_hmac_key.get_secret_value()
        if secret and not re.fullmatch(r"[0-9a-fA-F]{64}", secret):
            raise ValueError("AUTH_RATE_LIMIT_HMAC_KEY must be 64 hexadecimal characters.")
        if self.environment.lower() == "production":
            if not secret:
                raise ValueError("AUTH_RATE_LIMIT_HMAC_KEY is required in production.")
            if not self.trusted_proxy_cidrs:
                raise ValueError("TRUSTED_PROXY_CIDRS is required in production.")
        return self

    @property
    def trusted_proxy_networks(self) -> list[ipaddress.IPv4Network | ipaddress.IPv6Network]:
        return [
            ipaddress.ip_network(entry)
            for entry in self.trusted_proxy_cidrs.split(",")
            if entry
        ]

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
