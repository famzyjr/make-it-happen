"""Shared, database-backed fixed-window limits for public authentication routes."""

import hashlib
import hmac
import ipaddress
import re
from dataclasses import dataclass
from typing import Literal

import psycopg
from fastapi import Request

from . import database
from .config import settings

AuthOperation = Literal["login", "register"]


class AuthRateLimitExceeded(Exception):
    def __init__(self, retry_after: int):
        self.retry_after = max(1, retry_after)
        super().__init__("Authentication attempt limit reached.")


class AuthRateLimitUnavailable(Exception):
    """Limiter configuration or storage is unavailable; never bypass the limit."""


@dataclass(frozen=True)
class LimitDimension:
    scope: str
    identity: str
    limit: int
    window_seconds: int


def _client_ip(request: Request) -> str:
    client = request.client
    if client is None:
        raise AuthRateLimitUnavailable
    try:
        address = ipaddress.ip_address(client.host)
    except ValueError:
        raise AuthRateLimitUnavailable from None
    if address.version == 6 and address.ipv4_mapped:
        address = address.ipv4_mapped
    return address.compressed


def _dimensions(operation: AuthOperation, email: str, client_ip: str) -> list[LimitDimension]:
    if operation == "login":
        window = settings.auth_login_window_seconds
        return [
            LimitDimension("login_ip", client_ip, settings.auth_login_ip_limit, window),
            LimitDimension(
                "login_ip_email",
                f"{client_ip}\0{email}",
                settings.auth_login_ip_email_limit,
                window,
            ),
            LimitDimension("login_email", email, settings.auth_login_email_limit, window),
        ]

    window = settings.auth_register_window_seconds
    return [
        LimitDimension("register_ip", client_ip, settings.auth_register_ip_limit, window),
        LimitDimension("register_email", email, settings.auth_register_email_limit, window),
    ]


def _digest(scope: str, identity: str) -> str:
    secret = settings.auth_rate_limit_hmac_key.get_secret_value()
    if not re.fullmatch(r"[0-9a-fA-F]{64}", secret):
        raise AuthRateLimitUnavailable
    message = f"{scope}\0{identity}".encode("utf-8")
    return hmac.new(secret.encode("ascii"), message, hashlib.sha256).hexdigest()


def _connect_limiter_database():
    return database.connect()


def _consume(connection, dimension: LimitDimension) -> tuple[int, int, bool]:
    key_digest = _digest(dimension.scope, dimension.identity)
    for _ in range(2):
        window_start = connection.execute(
            """
            SELECT to_timestamp(
                floor(extract(epoch FROM clock_timestamp()) / %s) * %s
            ) AS window_start
            """,
            (dimension.window_seconds, dimension.window_seconds),
        ).fetchone()["window_start"]
        values = (
            dimension.scope,
            key_digest,
            dimension.window_seconds,
            window_start,
        )
        row = connection.execute(
            """
            INSERT INTO auth_rate_limits (
                scope, key_digest, window_seconds, window_start, expires_at, attempts
            ) VALUES (%s, %s, %s, %s, %s + %s * interval '1 second', 1)
            ON CONFLICT (scope, key_digest, window_seconds, window_start) DO NOTHING
            RETURNING attempts,
                GREATEST(
                    1,
                    ceil(extract(epoch FROM expires_at - clock_timestamp()))
                )::integer AS retry_after
            """,
            (*values, window_start, dimension.window_seconds),
        ).fetchone()
        if row is not None:
            return row["attempts"], row["retry_after"], True

        row = connection.execute(
            """
            UPDATE auth_rate_limits
            SET attempts = LEAST(attempts + 1, %s)
            WHERE scope = %s AND key_digest = %s
              AND window_seconds = %s AND window_start = %s
            RETURNING attempts,
                GREATEST(
                    1,
                    ceil(extract(epoch FROM expires_at - clock_timestamp()))
                )::integer AS retry_after
            """,
            (dimension.limit + 1, *values),
        ).fetchone()
        if row is not None:
            return row["attempts"], row["retry_after"], False

    raise AuthRateLimitUnavailable


def admit_auth_attempt(operation: AuthOperation, email: str, request: Request) -> None:
    """Commit all applicable counters before credential lookup or password work."""

    client_ip = _client_ip(request)
    dimensions = _dimensions(operation, email, client_ip)
    # IP is intentionally first: an exhausted IP must not create identifier rows.
    ip_dimension, identifier_dimensions = dimensions[0], dimensions[1:]
    retry_after = 0
    new_rows = 0
    connection = None

    try:
        connection = _connect_limiter_database()
        attempts, wait, created = _consume(connection, ip_dimension)
        new_rows += int(created)
        if attempts > ip_dimension.limit:
            retry_after = wait
        else:
            for dimension in sorted(identifier_dimensions, key=lambda item: item.scope):
                attempts, wait, created = _consume(connection, dimension)
                new_rows += int(created)
                if attempts > dimension.limit:
                    retry_after = max(retry_after, wait)

        if new_rows:
            capacity = connection.execute(
                """
                UPDATE auth_rate_limit_capacity
                SET active_rows = active_rows + %s
                WHERE id = 1 AND active_rows + %s <= %s
                RETURNING active_rows
                """,
                (
                    new_rows,
                    new_rows,
                    settings.auth_rate_limit_max_rows,
                ),
            ).fetchone()
            if capacity is None:
                raise AuthRateLimitUnavailable

        # Commit before returning a throttle decision or allowing auth work. A later
        # credential failure or rollback cannot refund this admitted attempt.
        connection.commit()
    except AuthRateLimitUnavailable:
        if connection is not None:
            try:
                connection.rollback()
            except psycopg.Error:
                pass
        raise
    except psycopg.Error:
        if connection is not None:
            try:
                connection.rollback()
            except psycopg.Error:
                pass
        raise AuthRateLimitUnavailable from None
    finally:
        if connection is not None:
            try:
                connection.close()
            except psycopg.Error:
                raise AuthRateLimitUnavailable from None

    if retry_after:
        raise AuthRateLimitExceeded(retry_after)
