"""Echte koppeling met Sonos via SoCo (UPnP op het lokale netwerk)."""

from __future__ import annotations

import datetime as dt
import json
import logging
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import soco
import soco.config
from soco.alarms import Alarm, Alarms
from soco.plugins.sharelink import ShareLinkPlugin

log = logging.getLogger("bridge.backend")


KNOWN_FILE = ".known_speakers.json"
MAX_KNOWN = 16


def load_known(path: str = KNOWN_FILE) -> list[str]:
    """IP's van speakers die we eerder vonden (zodat een trage S1 niet 'verdwijnt')."""
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        return [ip for ip in data.get("ips", []) if isinstance(ip, str)][:MAX_KNOWN]
    except (OSError, ValueError):
        return []


def save_known(ips: list[str], path: str = KNOWN_FILE) -> None:
    merged: list[str] = []
    for ip in [*ips, *load_known(path)]:
        if ip and ip not in merged:
            merged.append(ip)
    try:
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({"ips": merged[:MAX_KNOWN]}, fh)
    except OSError as exc:
        log.warning("Kon bekende speakers niet opslaan: %s", exc)


def expand_households(seeds: list) -> list:
    """Vraag per Sonos-huishouden (S1, S2, ...) één keer alle zones op en voeg ze samen."""
    zones: dict = {}
    done: set = set()
    for sp in seeds:
        try:
            household = sp.household_id
        except Exception:  # noqa: BLE001
            household = None
        if household is not None and household in done:
            continue
        try:
            members = list(sp.all_zones)
            if household is not None:
                done.add(household)
        except Exception:  # noqa: BLE001
            members = [sp]
        for z in members:
            zones.setdefault(z.uid, z)
        zones.setdefault(sp.uid, sp)
    return list(zones.values())


class SoCoBackend:
    def __init__(self, fallback_ips: list[str], known_file: str = KNOWN_FILE):
        self.fallback_ips = fallback_ips
        self.known_file = known_file
        # Standaard wacht SoCo 20 s op een speaker die niet antwoordt; dat is te lang.
        soco.config.REQUEST_TIMEOUT = 6

    # ---------- discovery ----------
    @staticmethod
    def _probe(ips: list[str]) -> list:
        """Vraag meerdere IP's tegelijk of er een Sonos achter zit."""

        def one(ip: str):
            try:
                speaker = soco.SoCo(ip)
                _ = speaker.uid
                return speaker
            except Exception as exc:  # noqa: BLE001
                log.info("Geen Sonos op %s: %s", ip, exc)
                return None

        if not ips:
            return []
        with ThreadPoolExecutor(max_workers=min(8, len(ips))) as pool:
            return [sp for sp in pool.map(one, ips) if sp is not None]

    def discover(self) -> list:
        """Alle speakers op het netwerk, ook als S1 en S2 allebei aanwezig zijn."""
        seeds: list = []
        try:
            seeds = list(soco.discover(timeout=4, include_invisible=True) or [])
        except Exception as exc:  # noqa: BLE001
            log.warning("Multicast-discovery mislukt: %s", exc)
        # Vaste IP's en eerder gevonden speakers altijd meenemen: een oude S1-speaker
        # reageert soms te traag op multicast en zou anders even 'verdwijnen'.
        seen = {getattr(sp, "ip_address", None) for sp in seeds}
        extra = [ip for ip in dict.fromkeys([*self.fallback_ips, *load_known(self.known_file)]) if ip not in seen]
        seeds += self._probe(extra)
        if not seeds and not self.fallback_ips:
            try:
                seeds = list(soco.discover(timeout=5, include_invisible=True, allow_network_scan=True) or [])
            except Exception as exc:  # noqa: BLE001
                log.warning("Netwerkscan mislukt: %s", exc)
        zones = expand_households(seeds)
        if zones:
            save_known([z.ip_address for z in zones if getattr(z, "ip_address", None)], self.known_file)
        return zones

    def zone_xml(self, speaker) -> str:
        return speaker.zoneGroupTopology.GetZoneGroupState()["ZoneGroupState"]

    # ---------- favorieten ----------
    def favorites(self, speaker) -> list[dict]:
        result = []
        for index, fav in enumerate(speaker.music_library.get_sonos_favorites()):
            art = getattr(fav, "album_art_uri", None) or None
            if art and art.startswith("/"):
                art = f"http://{speaker.ip_address}:1400{art}"
            result.append(
                {
                    "id": str(index),
                    "title": fav.title,
                    "description": getattr(fav, "description", None),
                    "art": art,
                    "_obj": fav,
                }
            )
        return result

    def play_favorite(self, coordinator, fav_obj) -> None:
        ref = fav_obj.reference
        uri = ref.get_uri() if hasattr(ref, "get_uri") else None
        is_container = "container" in (getattr(ref, "item_class", "") or "")
        if is_container or (uri and uri.startswith("x-rincon-cpcontainer")):
            coordinator.clear_queue()
            coordinator.add_to_queue(ref)
            coordinator.play_from_queue(0)
        else:
            coordinator.play_uri(uri, fav_obj.resource_meta_data)

    # ---------- Spotify via de Sonos-wachtrij ----------
    def sharelink(self, coordinator, uri: str, position: int = 0, as_next: bool = False) -> int:
        return ShareLinkPlugin(coordinator).add_share_link_to_queue(uri, position=position, as_next=as_next)

    # ---------- radio ----------
    def tunein_search(self, query: str) -> list[dict]:
        url = "https://opml.radiotime.com/Search.ashx?" + urllib.parse.urlencode(
            {"query": query, "render": "json", "formats": "mp3,aac,ogg,hls", "types": "station"}
        )
        req = urllib.request.Request(url, headers={"User-Agent": "sonos-bridge/1.0"})
        with urllib.request.urlopen(req, timeout=6) as resp:  # noqa: S310 (vaste https-URL)
            data = json.loads(resp.read().decode("utf-8"))
        stations = []
        for item in data.get("body", []):
            guide = item.get("guide_id", "")
            if item.get("type") == "audio" and guide.startswith("s"):
                stations.append(
                    {
                        "id": guide,
                        "title": item.get("text", "Zender"),
                        "subtitle": item.get("subtext"),
                        "art": item.get("image"),
                    }
                )
        return stations[:25]

    # ---------- wekkers ----------
    def list_alarms(self, any_zone) -> list:
        alarms = Alarms()
        alarms.update(any_zone)
        return list(alarms)

    def save_alarm(self, zone, data: dict, existing=None):
        start = dt.datetime.strptime(data["time"], "%H:%M").time()
        duration = dt.time(hour=data["durationMinutes"] // 60, minute=data["durationMinutes"] % 60)
        alarm = existing or Alarm(zone)
        alarm.zone = zone
        alarm.start_time = start
        alarm.duration = duration
        alarm.recurrence = data["recurrence"]
        alarm.enabled = data["enabled"]
        alarm.volume = data["volume"]
        alarm.include_linked_zones = data["includeGrouped"]
        alarm.program_uri = data.get("programUri")
        alarm.program_metadata = data.get("programMetadata", "")
        alarm.save()
        return alarm

    def delete_alarm(self, alarm) -> None:
        alarm.remove()
