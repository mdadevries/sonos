"""HTTP-API van de bridge. Draait thuis, wordt via een tunnel aangesproken door Vercel."""

from __future__ import annotations

import logging
import threading
import urllib.request
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import Body, FastAPI, Query, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field, field_validator

from .config import Settings
from .security import AuthGuard, RateLimiter, client_ip, secret_ok
from .service import UPNP_NOT_NOW, BadRequest, NotFound, SonosService
from .topology import valid_recurrence

log = logging.getLogger("bridge")
MAX_BODY = 16 * 1024


# ---------------------------------------------------------------- modellen
class VolumeBody(BaseModel):
    volume: int = Field(ge=0, le=100)


class MuteBody(BaseModel):
    mute: bool


class JoinBody(BaseModel):
    targetId: str = Field(min_length=3, max_length=64)


class PairBody(BaseModel):
    leftId: str = Field(min_length=3, max_length=64)
    rightId: str = Field(min_length=3, max_length=64)


class TransportBody(BaseModel):
    action: Literal["play", "pause", "toggle", "next", "previous", "stop"]


class SeekBody(BaseModel):
    positionMs: int = Field(ge=0, le=24 * 3600 * 1000)


class PlayModeBody(BaseModel):
    shuffle: bool | None = None
    repeat: Literal["off", "all", "one"] | None = None


class SpotifyBody(BaseModel):
    uri: str = Field(min_length=10, max_length=200)
    mode: Literal["play", "queue", "next"] = "play"


class TakeoverBody(BaseModel):
    trackUri: str = Field(min_length=10, max_length=200)
    contextUri: str | None = Field(default=None, max_length=200)
    positionMs: int = Field(default=0, ge=0, le=24 * 3600 * 1000)


class MoveBody(BaseModel):
    fromIndex: int = Field(ge=0)
    toIndex: int = Field(ge=0)


class IndexBody(BaseModel):
    index: int = Field(ge=0)


class FavoriteBody(BaseModel):
    favoriteId: str = Field(max_length=16)


class RadioBody(BaseModel):
    stationId: str = Field(max_length=16)
    title: str = Field(default="Radio", max_length=120)


class SleepBody(BaseModel):
    minutes: int | None = Field(default=None, ge=0, le=180)


class EqBody(BaseModel):
    bass: int | None = Field(default=None, ge=-10, le=10)
    treble: int | None = Field(default=None, ge=-10, le=10)
    loudness: bool | None = None
    nightMode: bool | None = None
    dialogMode: bool | None = None


class AlarmBody(BaseModel):
    speakerId: str = Field(min_length=3, max_length=64)
    time: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    durationMinutes: int = Field(default=60, ge=5, le=23 * 60)
    recurrence: str = "DAILY"
    enabled: bool = True
    volume: int = Field(default=20, ge=0, le=100)
    includeGrouped: bool = False
    favoriteId: str | None = Field(default=None, max_length=16)
    keepProgram: bool = False  # bestaand wekgeluid houden

    @field_validator("recurrence")
    @classmethod
    def _rec(cls, v: str) -> str:
        if not valid_recurrence(v):
            raise ValueError("Ongeldige herhaling")
        return v


# ---------------------------------------------------------------- app
def create_app(settings: Settings | None = None, service: SonosService | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    logging.basicConfig(level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    if service is None:
        if settings.mock:
            from .fake import FakeBackend

            backend = FakeBackend()
            log.warning("BRIDGE_MOCK staat aan: nep-speakers, geen echte Sonos")
        else:
            from .backend import SoCoBackend

            backend = SoCoBackend(settings.fallback_ips)
        service = SonosService(backend, settings.state_cache_seconds, settings.discovery_interval)

    limiter = RateLimiter(settings.rate_per_minute)
    guard = AuthGuard(settings.auth_fail_limit)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        threading.Thread(target=lambda: service.refresh(force=True), daemon=True).start()
        yield

    app = FastAPI(title="Sonos Bridge", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.state.service = service

    @app.middleware("http")
    async def security(request: Request, call_next):
        if request.url.path == "/health":
            return await call_next(request)
        headers = {k.lower(): v for k, v in request.headers.items()}
        ip = client_ip(headers, request.client.host if request.client else "?")
        if not secret_ok(headers.get("authorization"), settings.secret):
            if guard.is_locked(ip):
                return JSONResponse({"error": "Te veel foute pogingen"}, status_code=429)
            guard.fail(ip)
            log.warning("Geweigerd verzoek van %s naar %s", ip, request.url.path)
            return JSONResponse({"error": "Geen toegang"}, status_code=401)
        guard.success(ip)
        if not limiter.allow(ip):
            return JSONResponse(
                {"error": "Rustig aan, te veel verzoeken"},
                status_code=429,
                headers={"Retry-After": str(limiter.retry_after(ip))},
            )
        length = request.headers.get("content-length")
        if length and length.isdigit() and int(length) > MAX_BODY:
            return JSONResponse({"error": "Verzoek te groot"}, status_code=413)
        return await call_next(request)

    @app.exception_handler(NotFound)
    async def _nf(_r, exc):
        return JSONResponse({"error": str(exc)}, status_code=404)

    @app.exception_handler(BadRequest)
    async def _br(_r, exc):
        return JSONResponse({"error": str(exc)}, status_code=400)

    @app.exception_handler(Exception)
    async def _err(_r, exc):
        code = str(getattr(exc, "error_code", ""))
        if code in UPNP_NOT_NOW:
            log.info("Sonos weigerde opdracht (UPnP %s)", code)
            return JSONResponse(
                {
                    "error": "Dat kan niet bij wat er nu speelt (bijv. radio, tv of Spotify Connect).",
                    "detail": f"UPnP {code}",
                },
                status_code=400,
            )
        log.exception("Fout bij Sonos-opdracht")
        name = type(exc).__name__
        msg = "Sonos weigerde de opdracht" if "UPnP" in name else "Sonos reageerde niet"
        return JSONResponse({"error": msg, "detail": f"{name}: {exc}"[:300]}, status_code=502)

    ok = {"ok": True}

    # ---- status
    @app.get("/health")
    def health():
        return {"ok": True}

    @app.get("/state")
    def state():
        return service.state()

    @app.post("/rediscover")
    def rediscover():
        service.refresh(force=True)
        service.invalidate()
        return service.state()

    @app.get("/art")
    def art(u: str = Query(max_length=2000)):
        if not service.art_allowed(u):
            return JSONResponse({"error": "Niet toegestaan"}, status_code=403)
        with urllib.request.urlopen(u, timeout=5) as resp:  # noqa: S310 (alleen eigen speakers)
            data = resp.read(2_000_000)
            ctype = resp.headers.get("Content-Type", "image/jpeg")
        return Response(data, media_type=ctype, headers={"Cache-Control": "public, max-age=86400"})

    # ---- speakers
    @app.post("/speakers/{uid}/volume")
    def speaker_volume(uid: str, body: VolumeBody):
        service.set_volume(uid, body.volume)
        return ok

    @app.post("/speakers/{uid}/mute")
    def speaker_mute(uid: str, body: MuteBody):
        service.set_mute(uid, body.mute)
        return ok

    @app.post("/speakers/{uid}/join")
    def speaker_join(uid: str, body: JoinBody):
        service.join(uid, body.targetId)
        return ok

    @app.post("/speakers/{uid}/unjoin")
    def speaker_unjoin(uid: str):
        service.unjoin(uid)
        return ok

    @app.get("/speakers/{uid}/eq")
    def speaker_eq(uid: str):
        return service.eq(uid)

    @app.post("/speakers/{uid}/eq")
    def speaker_set_eq(uid: str, body: EqBody):
        return service.set_eq(uid, body.model_dump())

    # ---- groepen
    @app.post("/groups/all")
    def group_all(coordinatorId: str | None = Body(default=None, embed=True)):  # noqa: N803
        service.group_all(coordinatorId)
        return ok

    @app.post("/groups/none")
    def group_none():
        service.ungroup_all()
        return ok

    @app.post("/groups/{gid}/volume")
    def group_volume(gid: str, body: VolumeBody):
        service.set_group_volume(gid, body.volume)
        return ok

    @app.post("/groups/{gid}/mute")
    def group_mute(gid: str, body: MuteBody):
        service.set_group_mute(gid, body.mute)
        return ok

    @app.post("/groups/{gid}/transport")
    def group_transport(gid: str, body: TransportBody):
        service.transport(gid, body.action)
        return ok

    @app.post("/groups/{gid}/seek")
    def group_seek(gid: str, body: SeekBody):
        service.seek(gid, body.positionMs)
        return ok

    @app.post("/groups/{gid}/playmode")
    def group_playmode(gid: str, body: PlayModeBody):
        service.set_play_mode(gid, body.shuffle, body.repeat)
        return ok

    @app.post("/groups/{gid}/spotify")
    def group_spotify(gid: str, body: SpotifyBody):
        return service.play_spotify(gid, body.uri, body.mode)

    @app.post("/groups/{gid}/takeover")
    def group_takeover(gid: str, body: TakeoverBody):
        return service.takeover(gid, body.contextUri, body.trackUri, body.positionMs)

    @app.post("/groups/{gid}/sleep")
    def group_sleep(gid: str, body: SleepBody):
        service.set_sleep(gid, body.minutes)
        return ok

    # ---- wachtrij
    @app.get("/groups/{gid}/queue")
    def queue(gid: str):
        return service.queue(gid)

    @app.post("/groups/{gid}/queue/move")
    def queue_move(gid: str, body: MoveBody):
        service.queue_move(gid, body.fromIndex, body.toIndex)
        return ok

    @app.post("/groups/{gid}/queue/remove")
    def queue_remove(gid: str, body: IndexBody):
        service.queue_remove(gid, body.index)
        return ok

    @app.post("/groups/{gid}/queue/play")
    def queue_play(gid: str, body: IndexBody):
        service.queue_play(gid, body.index)
        return ok

    @app.post("/groups/{gid}/queue/clear")
    def queue_clear(gid: str):
        service.queue_clear(gid)
        return ok

    # ---- favorieten & radio
    @app.get("/favorites")
    def favorites(refresh: bool = False):
        return {"items": service.favorites(force=refresh)}

    @app.post("/groups/{gid}/favorite")
    def play_favorite(gid: str, body: FavoriteBody):
        service.play_favorite(gid, body.favoriteId)
        return ok

    @app.get("/radio/search")
    def radio_search(q: str = Query(min_length=1, max_length=80)):
        return {"items": service.radio_search(q)}

    @app.post("/groups/{gid}/radio")
    def play_radio(gid: str, body: RadioBody):
        service.play_radio(gid, body.stationId, body.title)
        return ok

    # ---- stereopaar
    @app.post("/pairs")
    def create_pair(body: PairBody):
        service.create_pair(body.leftId, body.rightId)
        return ok

    @app.post("/pairs/{uid}/separate")
    def separate_pair(uid: str):
        service.separate_pair(uid)
        return ok

    # ---- wekkers
    @app.get("/alarms")
    def alarms():
        return {"items": service.alarms()}

    @app.post("/alarms")
    def create_alarm(body: AlarmBody):
        return service.save_alarm(body.model_dump())

    @app.put("/alarms/{alarm_id}")
    def update_alarm(alarm_id: str, body: AlarmBody):
        return service.save_alarm(body.model_dump(), alarm_id)

    @app.delete("/alarms/{alarm_id}")
    def delete_alarm(alarm_id: str):
        service.delete_alarm(alarm_id)
        return ok

    return app


def run() -> None:
    import os

    import uvicorn

    uvicorn.run(
        create_app(),
        host=os.environ.get("BRIDGE_HOST", "0.0.0.0"),  # noqa: S104
        port=int(os.environ.get("BRIDGE_PORT", "8787")),
        proxy_headers=True,
        forwarded_allow_ips="*",
        log_level="warning",
    )


if __name__ == "__main__":
    run()
