"""Resolve client addresses without trusting caller-controlled forwarding headers."""

import ipaddress
from collections.abc import Iterable
from typing import Any


IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address
IPNetwork = ipaddress.IPv4Network | ipaddress.IPv6Network


def _normalized_address(value: str) -> IPAddress:
    address = ipaddress.ip_address(value.strip())
    if isinstance(address, ipaddress.IPv6Address):
        return address.ipv4_mapped or address
    return address


class TrustedProxyClientIPMiddleware:
    """Honor X-Forwarded-For only when the direct peer is explicitly trusted."""

    def __init__(self, app: Any, trusted_proxy_networks: Iterable[IPNetwork]):
        self.app = app
        self.trusted_proxy_networks = tuple(trusted_proxy_networks)

    def _is_trusted(self, address: IPAddress) -> bool:
        return any(
            address.version == network.version and address in network
            for network in self.trusted_proxy_networks
        )

    def _client_address(self, scope: dict[str, Any]) -> IPAddress | None:
        client = scope.get("client")
        if not client:
            return None
        try:
            peer = _normalized_address(client[0])
        except (TypeError, ValueError):
            return None

        if not self._is_trusted(peer):
            return peer

        forwarded_for = ",".join(
            value.decode("latin-1")
            for name, value in scope.get("headers", ())
            if name.lower() == b"x-forwarded-for"
        )
        if not forwarded_for:
            return peer

        try:
            forwarded = [_normalized_address(item) for item in forwarded_for.split(",")]
        except ValueError:
            return peer
        if not forwarded:
            return peer

        # Walk from the nearest forwarded hop toward the client, skipping only
        # addresses that are themselves inside the explicitly trusted ranges.
        current = peer
        for candidate in reversed(forwarded):
            if not self._is_trusted(current):
                break
            current = candidate
            if not self._is_trusted(candidate):
                break
        return current

    async def __call__(self, scope, receive, send):
        if scope.get("type") == "http":
            resolved = self._client_address(scope)
            if resolved is not None:
                client = scope.get("client")
                scope = dict(scope)
                scope["client"] = (resolved.compressed, client[1])
        await self.app(scope, receive, send)
