"""Configuratie van de bridge, gelezen uit omgevingsvariabelen."""

from __future__ import annotations

import os
from dataclasses import dataclass, field


def _list(value: str | None) -> list[str]:
    if not value:
        return []
    return [v.strip() for v in value.split(",") if v.strip()]


@dataclass(frozen=True)
class Settings:
    secret: str
    fallback_ips: list[str] = field(default_factory=list)
    mock: bool = False
    rate_per_minute: int = 240
    auth_fail_limit: int = 10
    state_cache_seconds: float = 1.2
    discovery_interval: float = 60.0
    log_level: str = "INFO"

    @staticmethod
    def from_env() -> Settings:
        secret = os.environ.get("BRIDGE_SECRET", "")
        mock = os.environ.get("BRIDGE_MOCK", "").lower() in {"1", "true", "yes"}
        if len(secret) < 24:
            raise RuntimeError(
                "BRIDGE_SECRET ontbreekt of is te kort (minimaal 24 tekens). Maak er een met: openssl rand -hex 32"
            )
        return Settings(
            secret=secret,
            fallback_ips=_list(os.environ.get("SONOS_IPS")),
            mock=mock,
            rate_per_minute=int(os.environ.get("BRIDGE_RATE_PER_MINUTE", "240")),
            auth_fail_limit=int(os.environ.get("BRIDGE_AUTH_FAIL_LIMIT", "10")),
            log_level=os.environ.get("LOG_LEVEL", "INFO").upper(),
        )
