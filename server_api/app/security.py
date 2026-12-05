"""Password hashing and opaque session-token helpers.

The API deliberately uses the Python standard library here so the backend has
no native build dependencies. Passwords are stored as PBKDF2-HMAC-SHA256
hashes, and only a SHA-256 digest of each session token is persisted.
"""

import base64
import hashlib
import hmac
import secrets
from datetime import datetime, timezone

PBKDF2_ITERATIONS = 600_000
PBKDF2_ALGORITHM = "sha256"
SESSION_TOKEN_BYTES = 32


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def to_iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat()


def parse_iso(value: str) -> datetime:
    return datetime.fromisoformat(value)


def _encode(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def _decode(value: str) -> bytes:
    return base64.b64decode(value.encode("ascii"))


def hash_password(password: str) -> str:
    """Return a salted PBKDF2 hash in a self-describing format."""

    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        PBKDF2_ALGORITHM,
        password.encode("utf-8"),
        salt,
        PBKDF2_ITERATIONS,
    )
    return (
        f"pbkdf2_{PBKDF2_ALGORITHM}"
        f"${PBKDF2_ITERATIONS}"
        f"${_encode(salt)}"
        f"${_encode(digest)}"
    )


def verify_password(password: str, stored_hash: str) -> bool:
    """Check a password against a stored PBKDF2 hash."""

    try:
        algorithm, iterations, salt, expected_digest = stored_hash.split("$")
        if algorithm != f"pbkdf2_{PBKDF2_ALGORITHM}":
            return False

        digest = hashlib.pbkdf2_hmac(
            PBKDF2_ALGORITHM,
            password.encode("utf-8"),
            _decode(salt),
            int(iterations),
        )
    except (TypeError, ValueError):
        return False

    return hmac.compare_digest(digest, _decode(expected_digest))


def create_session_token() -> tuple[str, str]:
    """Create a raw bearer token and the digest stored in the database."""

    token = secrets.token_urlsafe(SESSION_TOKEN_BYTES)
    return token, hash_session_token(token)


def hash_session_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
