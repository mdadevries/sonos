"""Alle Sonos-logica. Werkt met elke backend die SoCo-achtige objecten levert."""

from __future__ import annotations

import logging
import threading
import time
from typing import Any

from soco.core import SoCo

from .topology import (
    PLAY_MODES,
    TRANSPORT_STATES,
    hms_to_ms,
    ms_to_hms,
    normalize_spotify_uri,
    parse_pairs,
    play_mode_to_flags,
    spotify_uri_from_sonos,
    system_from_version,
    tunein_uri,
)

log = logging.getLogger("bridge.service")


SPOTIFY_HINT = (
    "Spotify kon niet op Sonos gezet worden. Check in de S1-app of Spotify gekoppeld is "
    "(Instellingen → Diensten → Spotify)."
)

# UPnP-foutcodes die betekenen: dit kan niet bij wat er nu speelt
UPNP_NOT_NOW = {"701", "711", "712", "714", "718"}


class NotFound(Exception):
    pass


class BadRequest(Exception):
    pass


def _source_from_uri(uri: str | None) -> str:
    if not uri:
        return "none"
    try:
        source = SoCo.music_source_from_uri(uri)
    except Exception:  # noqa: BLE001
        return "unknown"
    return {
        "SPOTIFY_CONNECT": "spotify-connect",
        "RADIO": "radio",
        "LINE_IN": "line-in",
        "TV": "tv",
        "AIRPLAY": "airplay",
        "LIBRARY": "queue",
        "WEB_FILE": "web",
        "NONE": "none",
    }.get(source, "unknown")


class SonosService:
    def __init__(self, backend, cache_seconds: float = 1.2, discovery_interval: float = 60.0):
        self.backend = backend
        self.cache_seconds = cache_seconds
        self.discovery_interval = discovery_interval
        self._speakers: dict[str, Any] = {}
        self._info: dict[str, dict] = {}
        self._last_discovery = 0.0
        self._state: dict | None = None
        self._state_at = 0.0
        self._lock = threading.RLock()
        self._discovering = threading.Lock()
        self._favorites: list[dict] = []
        self._favorites_at = 0.0

    # ------------------------------------------------------------------ basis
    def refresh(self, force: bool = False, clear_if_empty: bool = False) -> None:
        """Speakers opnieuw zoeken. Zoeken gebeurt buiten het slot, zodat bediening niet hapert."""
        if not force and self._speakers and time.monotonic() - self._last_discovery < self.discovery_interval:
            return
        if not self._discovering.acquire(blocking=False):
            return  # er loopt al een zoekronde
        try:
            found = self.backend.discover()
        finally:
            self._discovering.release()
        with self._lock:
            self._last_discovery = time.monotonic()
            if found:
                self._speakers = {s.uid: s for s in found}
                self._state = None
            elif clear_if_empty:
                self._speakers = {}

    def start_background_discovery(self) -> threading.Thread:
        """Zoek elke minuut op de achtergrond, in plaats van tijdens een verzoek."""

        def loop() -> None:
            while True:
                try:
                    self.refresh(force=True)
                except Exception as exc:  # noqa: BLE001
                    log.warning("Zoeken naar speakers mislukt: %s", exc)
                time.sleep(self.discovery_interval)

        thread = threading.Thread(target=loop, daemon=True, name="discovery")
        thread.start()
        return thread

    def invalidate(self) -> None:
        with self._lock:
            self._state = None

    def _all(self) -> list:
        if not self._speakers:
            self.refresh(force=True)  # alleen de allereerste keer wachten
        return list(self._speakers.values())

    def _visible(self) -> list:
        out = []
        for s in self._all():
            try:
                if s.is_visible:
                    out.append(s)
            except Exception:  # noqa: BLE001, S112 (speaker even offline)
                continue
        return out

    def speaker(self, uid: str):
        self._all()
        s = self._speakers.get(uid)
        if s is None:
            self.refresh(force=True)
            s = self._speakers.get(uid)
        if s is None:
            raise NotFound("Speaker niet gevonden")
        return s

    def coordinator(self, group_id: str):
        """Group-ID is de UID van de coördinator."""
        s = self.speaker(group_id)
        return s.group.coordinator if s.group else s

    def _speaker_info(self, s) -> dict:
        if s.uid not in self._info:
            try:
                raw = s.get_speaker_info()
            except Exception:  # noqa: BLE001
                raw = {}
            try:
                household = s.household_id
            except Exception:  # noqa: BLE001
                household = None
            self._info[s.uid] = {
                "model": raw.get("model_name", "Sonos"),
                "system": system_from_version(raw.get("software_version")),
                "household": household,
            }
        return self._info[s.uid]

    def _model(self, s) -> str:
        return self._speaker_info(s)["model"]

    def _household(self, s) -> str | None:
        return self._speaker_info(s)["household"]

    # ------------------------------------------------------------------ status
    def state(self) -> dict:
        with self._lock:
            if self._state and time.monotonic() - self._state_at < self.cache_seconds:
                return self._state
            visible = self._visible()
            if not visible:
                self._state = {"speakers": [], "groups": [], "updatedAt": time.time()}
                self._state_at = time.monotonic()
                return self._state
            pairs: dict = {}
            seen_households: set = set()
            for sp in visible:
                hh = self._household(sp)
                if hh in seen_households:
                    continue
                seen_households.add(hh)
                try:
                    pairs.update(parse_pairs(self.backend.zone_xml(sp)))
                except Exception as exc:  # noqa: BLE001
                    log.debug("Stereoparen ophalen mislukt: %s", exc)

            speakers = []
            groups: dict[str, dict] = {}
            for s in visible:
                try:
                    group = s.group
                    coord = group.coordinator if group else s
                    speakers.append(
                        {
                            "id": s.uid,
                            "name": s.player_name,
                            "ip": s.ip_address,
                            "model": self._model(s),
                            "household": self._household(s),
                            "system": self._speaker_info(s)["system"],
                            "volume": s.volume,
                            "mute": s.mute,
                            "groupId": coord.uid,
                            "isCoordinator": coord.uid == s.uid,
                            "pair": pairs.get(s.uid),
                        }
                    )
                    if coord.uid not in groups:
                        groups[coord.uid] = self._group_state(group, coord)
                except Exception as exc:  # noqa: BLE001
                    log.warning("Status van %s mislukt: %s", getattr(s, "ip_address", "?"), exc)
            for g in groups.values():
                g["memberIds"] = [sp["id"] for sp in speakers if sp["groupId"] == g["id"]]
                names = sorted(
                    (sp["name"] for sp in speakers if sp["groupId"] == g["id"]),
                    key=lambda n, c=g["name"]: (n != c, n.lower()),
                )
                g["name"] = names[0] if len(names) == 1 else " + ".join(names)
            # S1 bovenaan (de vaste speakers in huis), daarna op naam
            speakers.sort(key=lambda x: (x.get("system") != "S1", x["name"].lower()))
            system_of = {sp["id"]: sp.get("system") for sp in speakers}
            self._state = {
                "speakers": speakers,
                "groups": sorted(groups.values(), key=lambda g: (system_of.get(g["id"]) != "S1", g["name"].lower())),
                "updatedAt": time.time(),
            }
            self._state_at = time.monotonic()
            return self._state

    def _group_state(self, group, coord) -> dict:
        transport = coord.get_current_transport_info()
        track = coord.get_current_track_info()
        media = {}
        uri = track.get("uri") or ""
        source = _source_from_uri(uri)
        if source == "radio":
            try:
                media = coord.get_current_media_info()
            except Exception:  # noqa: BLE001
                media = {}
        try:
            shuffle, repeat = play_mode_to_flags(coord.play_mode)
        except Exception:  # noqa: BLE001
            shuffle, repeat = False, "off"
        try:
            sleep = coord.get_sleep_timer()
        except Exception:  # noqa: BLE001
            sleep = None
        title = track.get("title") or None
        artist = track.get("artist") or None
        station = None
        if source == "radio":
            # bij radio staat de zender in channel; title is soms de stream-URL of ZPSTR-code
            station = media.get("channel") or None
            if not title or title.startswith(("x-", "ZPSTR")) or title == station:
                title = station
        try:
            group_volume = group.volume if group else coord.volume
            group_mute = group.mute if group else coord.mute
        except Exception:  # noqa: BLE001
            group_volume, group_mute = coord.volume, coord.mute
        return {
            "id": coord.uid,
            "coordinatorId": coord.uid,
            "name": coord.player_name,
            "memberIds": [],
            "volume": group_volume,
            "mute": group_mute,
            "sleepTimerSeconds": sleep,
            "playback": {
                "state": TRANSPORT_STATES.get(transport.get("current_transport_state", ""), "stopped"),
                "source": source,
                "shuffle": shuffle,
                "repeat": repeat,
                "queuePosition": int(track["playlist_position"]) - 1
                if str(track.get("playlist_position", "")).isdigit() and int(track["playlist_position"]) > 0
                else None,
                "track": None
                if not (title or artist)
                else {
                    "title": title or "Onbekend",
                    "artist": artist,
                    "album": track.get("album") or None,
                    "station": station,
                    "art": track.get("album_art") or None,
                    "durationMs": hms_to_ms(track.get("duration")),
                    "positionMs": hms_to_ms(track.get("position")),
                    "spotifyUri": spotify_uri_from_sonos(uri),
                },
            },
        }

    def art_allowed(self, url: str) -> bool:
        """Alleen album-art van onze eigen speakers proxyen (geen SSRF)."""
        for s in self._all():
            if url.startswith(f"http://{s.ip_address}:1400/"):
                return True
        return False

    # ------------------------------------------------------------------ volume
    def set_volume(self, uid: str, volume: int) -> None:
        self.speaker(uid).volume = max(0, min(100, int(volume)))
        self.invalidate()

    def set_mute(self, uid: str, mute: bool) -> None:
        self.speaker(uid).mute = bool(mute)
        self.invalidate()

    def set_group_volume(self, group_id: str, volume: int) -> None:
        coord = self.coordinator(group_id)
        coord.group.volume = max(0, min(100, int(volume)))
        self.invalidate()

    def set_group_mute(self, group_id: str, mute: bool) -> None:
        coord = self.coordinator(group_id)
        coord.group.mute = bool(mute)
        self.invalidate()

    # ------------------------------------------------------------------ groepen
    def join(self, uid: str, target_id: str) -> None:
        if uid == target_id:
            raise BadRequest("Een speaker kan niet bij zichzelf")
        speaker = self.speaker(uid)
        target = self.coordinator(target_id)
        if self._household(speaker) != self._household(target):
            raise BadRequest("Speakers van verschillende Sonos-systemen (S1 en S2) kunnen niet samen spelen")
        speaker.join(target)
        self.invalidate()

    def unjoin(self, uid: str) -> None:
        self.speaker(uid).unjoin()
        self.invalidate()

    def group_all(self, coordinator_id: str | None = None) -> None:
        visible = self._visible()
        if not visible:
            raise NotFound("Geen speakers gevonden")
        master = self.coordinator(coordinator_id) if coordinator_id else visible[0].group.coordinator
        household = self._household(master)
        for s in visible:
            if self._household(s) != household:
                continue  # S1 en S2 kunnen niet in één groep
            if s.uid != master.uid and s.group.coordinator.uid != master.uid:
                s.join(master)
        self.invalidate()

    def ungroup_all(self) -> None:
        for s in self._visible():
            if s.group and s.group.coordinator.uid != s.uid:
                s.unjoin()
        self.invalidate()

    def create_pair(self, left_id: str, right_id: str) -> None:
        if left_id == right_id:
            raise BadRequest("Kies twee verschillende speakers")
        left, right = self.speaker(left_id), self.speaker(right_id)
        left.create_stereo_pair(right)
        self.invalidate()
        self.refresh(force=True)

    def separate_pair(self, uid: str) -> None:
        self.speaker(uid).separate_stereo_pair()
        self.invalidate()
        self.refresh(force=True)

    # ------------------------------------------------------------------ afspelen
    def transport(self, group_id: str, action: str) -> None:
        coord = self.coordinator(group_id)
        if action == "toggle":
            state = coord.get_current_transport_info().get("current_transport_state")
            action = "pause" if state == "PLAYING" else "play"
        if action not in {"play", "pause", "next", "previous", "stop"}:
            raise BadRequest("Onbekende actie")
        getattr(coord, action)()
        self.invalidate()

    def seek(self, group_id: str, position_ms: int) -> None:
        self.coordinator(group_id).seek(ms_to_hms(position_ms))
        self.invalidate()

    def set_play_mode(self, group_id: str, shuffle: bool | None, repeat: str | None) -> None:
        coord = self.coordinator(group_id)
        cur_shuffle, cur_repeat = play_mode_to_flags(coord.play_mode)
        new = (cur_shuffle if shuffle is None else shuffle, cur_repeat if repeat is None else repeat)
        if new not in PLAY_MODES:
            raise BadRequest("Ongeldige afspeelmodus")
        coord.play_mode = PLAY_MODES[new]
        self.invalidate()

    def play_spotify(self, group_id: str, uri: str, mode: str) -> dict:
        canonical = normalize_spotify_uri(uri)
        if not canonical:
            raise BadRequest("Ongeldige Spotify-link")
        if mode not in {"play", "queue", "next"}:
            raise BadRequest("Onbekende modus")
        coord = self.coordinator(group_id)
        try:
            if mode == "play":
                coord.clear_queue()
                self.backend.sharelink(coord, canonical)
                coord.play_from_queue(0)
            elif mode == "next":
                pos = self._current_queue_index(coord)
                position = (pos + 2) if pos is not None else 0
                self.backend.sharelink(coord, canonical, position=position, as_next=True)
            else:
                self.backend.sharelink(coord, canonical)
        except (NotFound, BadRequest):
            raise
        except Exception as exc:
            log.warning("Spotify op Sonos mislukt: %s", exc)
            raise BadRequest(SPOTIFY_HINT) from exc
        self.invalidate()
        return {"ok": True, "uri": canonical}

    def takeover(self, group_id: str, context_uri: str | None, track_uri: str, position_ms: int = 0) -> dict:
        """Neem een Spotify Connect-sessie over in de Sonos-wachtrij (dan kun je hem aanpassen)."""
        track = normalize_spotify_uri(track_uri)
        if not track:
            raise BadRequest("Ongeldig nummer")
        context = normalize_spotify_uri(context_uri or "")
        coord = self.coordinator(group_id)
        try:
            coord.clear_queue()
            self.backend.sharelink(coord, context or track)
            index = 0
            if context:
                for i, item in enumerate(coord.get_queue(max_items=1000)):
                    res = item.resources[0].uri if getattr(item, "resources", None) else None
                    if spotify_uri_from_sonos(res) == track:
                        index = i
                        break
            coord.play_from_queue(index)
            if position_ms > 3000:
                try:
                    coord.seek(ms_to_hms(position_ms))
                except Exception as exc:  # noqa: BLE001
                    log.debug("Doorspoelen na overnemen mislukt: %s", exc)
        except (NotFound, BadRequest):
            raise
        except Exception as exc:
            log.warning("Overnemen mislukt: %s", exc)
            raise BadRequest(SPOTIFY_HINT) from exc
        self.invalidate()
        return {"ok": True, "index": index, "context": context}

    def _current_queue_index(self, coord) -> int | None:
        pos = str(coord.get_current_track_info().get("playlist_position", ""))
        return int(pos) - 1 if pos.isdigit() and int(pos) > 0 else None

    # ------------------------------------------------------------------ wachtrij
    def queue(self, group_id: str) -> dict:
        coord = self.coordinator(group_id)
        items = coord.get_queue(max_items=500, full_album_art_uri=True)
        out = []
        for i, item in enumerate(items):
            res = item.resources[0].uri if getattr(item, "resources", None) else None
            out.append(
                {
                    "index": i,
                    "title": item.title,
                    "artist": getattr(item, "creator", None),
                    "album": getattr(item, "album", None),
                    "art": getattr(item, "album_art_uri", None) or None,
                    "spotifyUri": spotify_uri_from_sonos(res),
                }
            )
        return {"items": out, "currentIndex": self._current_queue_index(coord)}

    def queue_move(self, group_id: str, start: int, new_pos: int) -> None:
        coord = self.coordinator(group_id)
        try:
            coord.move_in_queue(start, new_pos)
        except ValueError as exc:
            raise BadRequest(str(exc)) from exc
        self.invalidate()

    def queue_remove(self, group_id: str, index: int) -> None:
        coord = self.coordinator(group_id)
        if index < 0 or index >= coord.queue_size:
            raise BadRequest("Nummer staat niet in de wachtrij")
        coord.remove_from_queue(index)
        self.invalidate()

    def queue_clear(self, group_id: str) -> None:
        self.coordinator(group_id).clear_queue()
        self.invalidate()

    def queue_play(self, group_id: str, index: int) -> None:
        self.coordinator(group_id).play_from_queue(index)
        self.invalidate()

    # ------------------------------------------------------------------ favorieten & radio
    def favorites(self, force: bool = False) -> list[dict]:
        with self._lock:
            if force or not self._favorites or time.monotonic() - self._favorites_at > 300:
                visible = self._visible()
                if not visible:
                    return []
                self._favorites = self.backend.favorites(visible[0])
                self._favorites_at = time.monotonic()
            return [{k: v for k, v in f.items() if k != "_obj"} for f in self._favorites]

    def _favorite(self, fav_id: str) -> dict:
        self.favorites()
        for f in self._favorites:
            if f["id"] == fav_id:
                return f
        self.favorites(force=True)
        for f in self._favorites:
            if f["id"] == fav_id:
                return f
        raise NotFound("Favoriet niet gevonden")

    def play_favorite(self, group_id: str, fav_id: str) -> None:
        fav = self._favorite(fav_id)
        self.backend.play_favorite(self.coordinator(group_id), fav["_obj"])
        self.invalidate()

    def radio_search(self, query: str) -> list[dict]:
        query = query.strip()
        if len(query) < 2:
            return []
        return self.backend.tunein_search(query[:80])

    def play_radio(self, group_id: str, station_id: str, title: str) -> None:
        try:
            uri = tunein_uri(station_id)
        except ValueError as exc:
            raise BadRequest(str(exc)) from exc
        self.coordinator(group_id).play_uri(uri, title=title[:120] or "Radio")
        self.invalidate()

    # ------------------------------------------------------------------ slaaptimer
    def set_sleep(self, group_id: str, minutes: int | None) -> None:
        coord = self.coordinator(group_id)
        coord.set_sleep_timer(None if not minutes else int(minutes) * 60)
        self.invalidate()

    # ------------------------------------------------------------------ EQ
    def eq(self, uid: str) -> dict:
        s = self.speaker(uid)
        soundbar = bool(getattr(s, "is_soundbar", False))
        return {
            "bass": s.bass,
            "treble": s.treble,
            "loudness": s.loudness,
            "nightMode": s.night_mode if soundbar else None,
            "dialogMode": s.dialog_mode if soundbar else None,
        }

    def set_eq(self, uid: str, data: dict) -> dict:
        s = self.speaker(uid)
        if data.get("bass") is not None:
            s.bass = max(-10, min(10, int(data["bass"])))
        if data.get("treble") is not None:
            s.treble = max(-10, min(10, int(data["treble"])))
        if data.get("loudness") is not None:
            s.loudness = bool(data["loudness"])
        soundbar = bool(getattr(s, "is_soundbar", False))
        if data.get("nightMode") is not None:
            if not soundbar:
                raise BadRequest("Nachtmodus werkt alleen op soundbars")
            s.night_mode = bool(data["nightMode"])
        if data.get("dialogMode") is not None:
            if not soundbar:
                raise BadRequest("Spraakverbetering werkt alleen op soundbars")
            s.dialog_mode = bool(data["dialogMode"])
        return self.eq(uid)

    # ------------------------------------------------------------------ wekkers
    def _alarm_dict(self, alarm) -> dict:
        duration = alarm.duration
        return {
            "id": str(alarm.alarm_id),
            "speakerId": alarm.zone.uid if alarm.zone else None,
            "time": alarm.start_time.strftime("%H:%M"),
            "durationMinutes": (duration.hour * 60 + duration.minute) if duration else 60,
            "recurrence": alarm.recurrence,
            "enabled": bool(alarm.enabled),
            "volume": int(alarm.volume),
            "includeGrouped": bool(alarm.include_linked_zones),
            "sound": "chime"
            if not alarm.program_uri or alarm.program_uri.startswith("x-rincon-buzzer")
            else "favorite",
        }

    def alarms(self) -> list[dict]:
        visible = self._visible()
        if not visible:
            return []
        return sorted(
            (self._alarm_dict(a) for a in self.backend.list_alarms(visible[0])),
            key=lambda a: a["time"],
        )

    def _find_alarm(self, alarm_id: str):
        visible = self._visible()
        for a in self.backend.list_alarms(visible[0]) if visible else []:
            if str(a.alarm_id) == alarm_id:
                return a
        raise NotFound("Wekker niet gevonden")

    def _alarm_program(self, data: dict) -> dict:
        fav_id = data.get("favoriteId")
        if not fav_id:
            return {**data, "programUri": None, "programMetadata": ""}
        fav = self._favorite(fav_id)
        ref = fav["_obj"].reference
        return {
            **data,
            "programUri": ref.get_uri(),
            "programMetadata": fav["_obj"].resource_meta_data,
        }

    def save_alarm(self, data: dict, alarm_id: str | None = None) -> dict:
        zone = self.speaker(data["speakerId"])
        existing = self._find_alarm(alarm_id) if alarm_id else None
        if existing is not None and data.get("keepProgram"):
            program = {
                **data,
                "programUri": existing.program_uri,
                "programMetadata": getattr(existing, "program_metadata", ""),
            }
        else:
            program = self._alarm_program(data)
        alarm = self.backend.save_alarm(zone, program, existing)
        return self._alarm_dict(alarm)

    def delete_alarm(self, alarm_id: str) -> None:
        self.backend.delete_alarm(self._find_alarm(alarm_id))
