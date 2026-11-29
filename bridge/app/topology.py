"""Pure helpers om Sonos-data te vertalen (los testbaar, geen netwerk)."""

from __future__ import annotations

import re
import urllib.parse
import xml.etree.ElementTree as ET


def parse_pairs(zone_group_xml: str) -> dict[str, dict]:
    """Haal stereoparen uit de ZoneGroupState-XML.

    Geeft per speaker-UID terug: {"role": "L"|"R", "partnerId": uid}.
    Sonos noteert een paar als ChannelMapSet="UID1:LF,LF;UID2:RF,RF".
    """
    pairs: dict[str, dict] = {}
    if not zone_group_xml:
        return pairs
    try:
        root = ET.fromstring(zone_group_xml)  # noqa: S314 (komt van onze eigen speakers)
    except ET.ParseError:
        return pairs
    for member in root.iter():
        channel_map = member.attrib.get("ChannelMapSet")
        if not channel_map:
            continue
        entries = []
        for part in channel_map.split(";"):
            if ":" not in part:
                continue
            uid, channels = part.split(":", 1)
            entries.append((uid.strip(), channels.strip()))
        if len(entries) != 2:
            continue  # home theater-opstellingen (sub/surrounds) slaan we over
        (a_uid, a_ch), (b_uid, b_ch) = entries
        a_role = "L" if a_ch.startswith("LF") else "R"
        b_role = "L" if b_ch.startswith("LF") else "R"
        if a_role == b_role:
            continue
        pairs[a_uid] = {"role": a_role, "partnerId": b_uid}
        pairs[b_uid] = {"role": b_role, "partnerId": a_uid}
    return pairs


def hms_to_ms(value: str | None) -> int | None:
    """'0:03:21' -> 201000. Lege/ongeldige waarden -> None."""
    if not value or value in {"NOT_IMPLEMENTED", ""}:
        return None
    parts = value.split(":")
    try:
        nums = [int(float(p)) for p in parts]
    except ValueError:
        return None
    while len(nums) < 3:
        nums.insert(0, 0)
    h, m, s = nums[-3:]
    return ((h * 60 + m) * 60 + s) * 1000


def ms_to_hms(ms: int) -> str:
    total = max(0, int(ms // 1000))
    return f"{total // 3600}:{(total % 3600) // 60:02d}:{total % 60:02d}"


_SPOTIFY_RE = re.compile(r"spotify:(track|episode|album|playlist|artist):([A-Za-z0-9]+)")


def spotify_uri_from_sonos(uri: str | None) -> str | None:
    """'x-sonos-spotify:spotify%3atrack%3aABC?sid=9' -> 'spotify:track:ABC'."""
    if not uri:
        return None
    decoded = urllib.parse.unquote(uri)
    match = _SPOTIFY_RE.search(decoded)
    if not match:
        return None
    return f"spotify:{match.group(1)}:{match.group(2)}"


_SPOTIFY_URL_RE = re.compile(
    r"^https://open\.spotify\.com/(?:intl-[a-z-]+/)?(track|album|playlist|episode|show)/([A-Za-z0-9]+)"
)


def normalize_spotify_uri(value: str) -> str | None:
    """Accepteer spotify:...-URI's en open.spotify.com-links."""
    value = (value or "").strip()
    match = _SPOTIFY_URL_RE.match(value)
    if match:
        return f"spotify:{match.group(1)}:{match.group(2)}"
    if re.fullmatch(r"spotify:(track|album|playlist|episode|show):[A-Za-z0-9]+", value):
        return value
    return None


PLAY_MODES = {
    # (shuffle, repeat) -> Sonos play mode
    (False, "off"): "NORMAL",
    (False, "all"): "REPEAT_ALL",
    (False, "one"): "REPEAT_ONE",
    (True, "off"): "SHUFFLE_NOREPEAT",
    (True, "all"): "SHUFFLE",
    (True, "one"): "SHUFFLE_REPEAT_ONE",
}
PLAY_MODES_REVERSE = {v: k for k, v in PLAY_MODES.items()}


def play_mode_to_flags(mode: str) -> tuple[bool, str]:
    return PLAY_MODES_REVERSE.get(mode, (False, "off"))


def tunein_uri(station_id: str) -> str:
    """TuneIn-station (bv. 's24896') -> Sonos stream-URI."""
    if not re.fullmatch(r"[sp]\d+", station_id):
        raise ValueError("Ongeldige TuneIn-zender")
    return f"x-sonosapi-stream:{station_id}?sid=254&flags=8224&sn=0"


TRANSPORT_STATES = {
    "PLAYING": "playing",
    "TRANSITIONING": "loading",
    "PAUSED_PLAYBACK": "paused",
    "STOPPED": "stopped",
}

RECURRENCES = {"DAILY", "WEEKDAYS", "WEEKENDS", "ONCE"}


def valid_recurrence(value: str) -> bool:
    return value in RECURRENCES or bool(re.fullmatch(r"ON_[0-6]{1,7}", value))


def system_from_version(version: str | None) -> str | None:
    """Sonos-firmware 57.x en lager = S1, 58.x en hoger = S2 (bv. '57.19-41110' -> 'S1')."""
    if not version:
        return None
    match = re.match(r"(\d+)\.", version)
    if not match:
        return None
    return "S2" if int(match.group(1)) >= 58 else "S1"
