"""Nep-speakers voor tests en BRIDGE_MOCK=1 (bridge draaien zonder echte Sonos)."""

from __future__ import annotations

import datetime as dt
import itertools
from types import SimpleNamespace

from .topology import hms_to_ms, ms_to_hms


def _item(title, artist, album, uri, art=None):
    return SimpleNamespace(
        title=title,
        creator=artist,
        album=album,
        album_art_uri=art,
        resources=[SimpleNamespace(uri=uri)],
        duration="0:03:30",
    )


DEMO_QUEUE = [
    _item(
        "Blinding Lights", "The Weeknd", "After Hours", "x-sonos-spotify:spotify%3atrack%3a0VjIjW4GlUZAMYd2vXMi3b?sid=9"
    ),
    _item(
        "Levitating", "Dua Lipa", "Future Nostalgia", "x-sonos-spotify:spotify%3atrack%3a463CkQjx2Zk1yXoBuierM9?sid=9"
    ),
    _item(
        "Bad Guy",
        "Billie Eilish",
        "When We All Fall Asleep",
        "x-sonos-spotify:spotify%3atrack%3a2Fxmhks0bxGSBdJ92vM42m?sid=9",
    ),
]


class FakeHousehold:
    def __init__(self):
        self.speakers: dict[str, FakeSpeaker] = {}
        self.pairs: dict[str, str] = {}  # left uid -> right uid
        self.alarms: list = []
        self._alarm_ids = itertools.count(1)

    def add(self, speaker: FakeSpeaker) -> FakeSpeaker:
        speaker.household = self
        self.speakers[speaker.uid] = speaker
        return speaker


class FakeGroup:
    def __init__(self, coordinator: FakeSpeaker):
        self.coordinator = coordinator

    @property
    def members(self):
        hh = self.coordinator.household
        return {s for s in hh.speakers.values() if s._coord_uid == self.coordinator.uid}

    @property
    def uid(self):
        return self.coordinator.uid + ":1"

    @property
    def volume(self):
        vis = [m for m in self.members if m.is_visible]
        return round(sum(m.volume for m in vis) / len(vis)) if vis else 0

    @volume.setter
    def volume(self, value):
        current = self.volume or 1
        for m in self.members:
            m.volume = max(0, min(100, round(m.volume * value / current) if current else value))

    @property
    def mute(self):
        return all(m.mute for m in self.members if m.is_visible)

    @mute.setter
    def mute(self, value):
        for m in self.members:
            m.mute = value


class FakeSpeaker:
    def __init__(self, uid, name, ip, model="Play:5", soundbar=False, household="HH_S2", version="85.0-64110"):
        self.uid = uid
        self.household_id = household
        self.software_version = version
        self.player_name = name
        self.ip_address = ip
        self.model = model
        self.is_visible = True
        self.is_soundbar = soundbar
        self.volume = 20
        self.mute = False
        self.bass = 0
        self.treble = 0
        self.loudness = True
        self.night_mode = False if soundbar else None
        self.dialog_mode = False if soundbar else None
        self.play_mode = "NORMAL"
        self.queue_items: list = []
        self.queue_index = 0
        self.transport_state = "STOPPED"
        self.position_ms = 0
        self.current_uri = ""
        self.radio_title: str | None = None
        self.sleep_seconds: int | None = None
        self._coord_uid = uid
        self.household: FakeHousehold | None = None

    def __repr__(self):
        return f"<FakeSpeaker {self.player_name}>"

    def __hash__(self):
        return hash(self.uid)

    # --- groepen
    @property
    def group(self):
        return FakeGroup(self.household.speakers[self._coord_uid])

    def join(self, master):
        if master.household_id != self.household_id:
            raise RuntimeError("Ander huishouden")
        self._coord_uid = master.group.coordinator.uid

    def unjoin(self):
        self._coord_uid = self.uid

    def create_stereo_pair(self, right):
        if self.uid in self.household.pairs or right.uid in self.household.pairs.values():
            raise RuntimeError("Al onderdeel van een stereopaar")
        self.household.pairs[self.uid] = right.uid
        right.is_visible = False
        right._coord_uid = self._coord_uid

    def separate_stereo_pair(self):
        hh = self.household
        for left, right in list(hh.pairs.items()):
            if self.uid in (left, right):
                del hh.pairs[left]
                r = hh.speakers[right]
                r.is_visible = True
                r._coord_uid = r.uid
                return
        raise RuntimeError("Geen stereopaar")

    # --- info
    def get_speaker_info(self):
        return {"model_name": self.model, "software_version": self.software_version}

    @property
    def all_zones(self):
        return {z for z in self.household.speakers.values() if z.household_id == self.household_id}

    def get_current_transport_info(self):
        return {"current_transport_state": self.transport_state}

    def get_current_track_info(self):
        if self.radio_title:
            return {
                "title": self.current_uri,
                "artist": "",
                "album": "",
                "album_art": "",
                "position": "0:00:00",
                "duration": "",
                "uri": self.current_uri,
                "playlist_position": "0",
            }
        if not self.queue_items:
            return {
                "title": "",
                "artist": "",
                "album": "",
                "album_art": "",
                "position": "",
                "duration": "",
                "uri": "",
                "playlist_position": "0",
            }
        item = self.queue_items[self.queue_index]
        return {
            "title": item.title,
            "artist": item.creator,
            "album": item.album,
            "album_art": f"http://{self.ip_address}:1400/getaa?u={self.queue_index}",
            "position": ms_to_hms(self.position_ms),
            "duration": item.duration,
            "uri": item.resources[0].uri,
            "playlist_position": str(self.queue_index + 1),
        }

    def get_current_media_info(self):
        return {"channel": self.radio_title or "", "uri": self.current_uri}

    def get_sleep_timer(self):
        return self.sleep_seconds

    def set_sleep_timer(self, seconds):
        self.sleep_seconds = seconds

    # --- transport
    def play(self):
        self.transport_state = "PLAYING"

    def pause(self):
        self.transport_state = "PAUSED_PLAYBACK"

    def stop(self):
        self.transport_state = "STOPPED"

    def next(self):
        if self.queue_items:
            self.queue_index = min(self.queue_index + 1, len(self.queue_items) - 1)
            self.position_ms = 0

    def previous(self):
        self.queue_index = max(0, self.queue_index - 1)
        self.position_ms = 0

    def seek(self, hms):
        self.position_ms = hms_to_ms(hms) or 0

    @property
    def shuffle(self):
        return self.play_mode.startswith("SHUFFLE")

    # --- wachtrij
    @property
    def queue_size(self):
        return len(self.queue_items)

    def get_queue(self, max_items=100, full_album_art_uri=False):
        return self.queue_items[:max_items]

    def clear_queue(self):
        self.queue_items = []
        self.queue_index = 0

    def add_to_queue(self, item):
        self.queue_items.append(item)

    def play_from_queue(self, index, start=True):
        self.radio_title = None
        self.queue_index = index
        self.position_ms = 0
        if start:
            self.transport_state = "PLAYING"

    def move_in_queue(self, start, new_pos):
        if not (0 <= start < len(self.queue_items) and 0 <= new_pos < len(self.queue_items)):
            raise ValueError("Buiten bereik")
        item = self.queue_items.pop(start)
        self.queue_items.insert(new_pos, item)

    def remove_from_queue(self, index):
        self.queue_items.pop(index)
        if self.queue_index >= len(self.queue_items):
            self.queue_index = max(0, len(self.queue_items) - 1)

    def play_uri(self, uri="", meta="", title="", start=True, **_):
        self.current_uri = uri
        self.radio_title = title or "Radio"
        self.transport_state = "PLAYING" if start else "STOPPED"


class FakeBackend:
    def __init__(self, household: FakeHousehold | None = None):
        self.household = household or demo_household()
        self.sharelinks: list[tuple[str, str, int, bool]] = []

    def discover(self):
        return list(self.household.speakers.values())

    def zone_xml(self, speaker):
        members = []
        for s in self.household.speakers.values():
            attrs = f'UUID="{s.uid}" ZoneName="{s.player_name}"'
            if s.uid in self.household.pairs:
                right = self.household.pairs[s.uid]
                attrs += f' ChannelMapSet="{s.uid}:LF,LF;{right}:RF,RF"'
            members.append(f"<ZoneGroupMember {attrs}/>")
        return (
            "<ZoneGroupState><ZoneGroups><ZoneGroup>" + "".join(members) + "</ZoneGroup></ZoneGroups></ZoneGroupState>"
        )

    def favorites(self, speaker):
        def fav(i, title, uri, container=False):
            ref = SimpleNamespace(
                get_uri=lambda: uri,
                item_class="object.container.playlistContainer"
                if container
                else "object.item.audioItem.audioBroadcast",
            )
            return {
                "id": str(i),
                "title": title,
                "description": None,
                "art": None,
                "_obj": SimpleNamespace(title=title, reference=ref, resource_meta_data=""),
            }

        return [
            fav(0, "NPO Radio 2", "x-sonosapi-stream:s9483?sid=254&flags=8224&sn=0"),
            fav(1, "Qmusic", "x-sonosapi-stream:s87683?sid=254&flags=8224&sn=0"),
            fav(2, "Vrijdagmiddag-playlist", "x-rincon-cpcontainer:1006206cspotify", container=True),
        ]

    def play_favorite(self, coordinator, fav_obj):
        ref = fav_obj.reference
        if "container" in ref.item_class:
            coordinator.clear_queue()
            for item in DEMO_QUEUE:
                coordinator.add_to_queue(item)
            coordinator.play_from_queue(0)
        else:
            coordinator.play_uri(ref.get_uri(), title=fav_obj.title)

    def sharelink(self, coordinator, uri, position=0, as_next=False):
        self.sharelinks.append((coordinator.uid, uri, position, as_next))
        item = _item(f"Spotify {uri.split(':')[1]}", "Spotify", "", "x-sonos-spotify:" + uri.replace(":", "%3a"))
        if position and position <= len(coordinator.queue_items):
            coordinator.queue_items.insert(position - 1, item)
            return position
        coordinator.queue_items.append(item)
        return len(coordinator.queue_items)

    def tunein_search(self, query):
        return [
            {"id": "s9483", "title": "NPO Radio 2", "subtitle": "Hilversum", "art": None},
            {"id": "s6707", "title": "538", "subtitle": "Hits", "art": None},
        ]

    def list_alarms(self, any_zone):
        return list(self.household.alarms)

    def save_alarm(self, zone, data, existing=None):
        alarm = existing or SimpleNamespace(alarm_id=next(self.household._alarm_ids))
        alarm.zone = zone
        alarm.start_time = dt.datetime.strptime(data["time"], "%H:%M").time()
        alarm.duration = dt.time(hour=data["durationMinutes"] // 60, minute=data["durationMinutes"] % 60)
        alarm.recurrence = data["recurrence"]
        alarm.enabled = data["enabled"]
        alarm.volume = data["volume"]
        alarm.include_linked_zones = data["includeGrouped"]
        alarm.program_uri = data.get("programUri")
        alarm.program_metadata = data.get("programMetadata", "")
        if existing is None:
            self.household.alarms.append(alarm)
        return alarm

    def delete_alarm(self, alarm):
        self.household.alarms.remove(alarm)


def demo_household() -> FakeHousehold:
    hh = FakeHousehold()
    woonkamer = hh.add(FakeSpeaker("RINCON_WOONKAMER01400", "Woonkamer", "192.168.1.21"))
    hh.add(FakeSpeaker("RINCON_KEUKEN01400", "Keuken", "192.168.1.22"))
    hh.add(FakeSpeaker("RINCON_ZOLDER01400", "Zolder", "192.168.1.23", model="Play:3"))
    for item in DEMO_QUEUE:
        woonkamer.add_to_queue(item)
    woonkamer.transport_state = "PLAYING"
    woonkamer.position_ms = 61000
    return hh
