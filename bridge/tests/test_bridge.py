import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.fake import FakeBackend, demo_household
from app.main import create_app
from app.security import AuthGuard, RateLimiter, client_ip, secret_ok
from app.service import SonosService
from app.topology import (
    hms_to_ms,
    ms_to_hms,
    normalize_spotify_uri,
    parse_pairs,
    play_mode_to_flags,
    spotify_uri_from_sonos,
    tunein_uri,
    valid_recurrence,
)

SECRET = "x" * 32
H = {"Authorization": f"Bearer {SECRET}"}
WK, KK, ZL = "RINCON_WOONKAMER01400", "RINCON_KEUKEN01400", "RINCON_ZOLDER01400"


@pytest.fixture()
def env():
    backend = FakeBackend(demo_household())
    service = SonosService(backend, cache_seconds=0)
    settings = Settings(secret=SECRET, rate_per_minute=1000, auth_fail_limit=3)
    client = TestClient(create_app(settings, service), raise_server_exceptions=False)
    return client, backend


# ---------------------------------------------------------------- pure helpers
def test_parse_pairs():
    xml = '<Z><ZoneGroupMember UUID="A" ChannelMapSet="A:LF,LF;B:RF,RF"/><ZoneGroupMember UUID="C"/></Z>'
    assert parse_pairs(xml) == {"A": {"role": "L", "partnerId": "B"}, "B": {"role": "R", "partnerId": "A"}}
    assert parse_pairs("niet-xml") == {}
    # home theater met sub/surrounds wordt geen stereopaar
    ht = '<Z><M ChannelMapSet="A:LF,RF;S:SW,SW;L:LR,LR;R:RR,RR"/></Z>'
    assert parse_pairs(ht) == {}


def test_time_conversion():
    assert hms_to_ms("0:03:21") == 201000
    assert hms_to_ms("NOT_IMPLEMENTED") is None
    assert hms_to_ms("") is None
    assert ms_to_hms(201000) == "0:03:21"
    assert ms_to_hms(3_723_000) == "1:02:03"


def test_spotify_uris():
    assert spotify_uri_from_sonos("x-sonos-spotify:spotify%3atrack%3aABC123?sid=9") == "spotify:track:ABC123"
    assert spotify_uri_from_sonos("x-rincon-mp3radio://x") is None
    assert (
        normalize_spotify_uri("https://open.spotify.com/intl-nl/album/6wiUBliPe76YAVpNEdidpY?si=1")
        == "spotify:album:6wiUBliPe76YAVpNEdidpY"
    )
    assert normalize_spotify_uri("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M") == "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"
    assert normalize_spotify_uri("spotify:track:../../etc") is None
    assert normalize_spotify_uri("https://evil.com/track/abc") is None


def test_play_modes_and_misc():
    assert play_mode_to_flags("SHUFFLE") == (True, "all")
    assert play_mode_to_flags("REPEAT_ONE") == (False, "one")
    assert tunein_uri("s9483").startswith("x-sonosapi-stream:s9483?sid=254")
    with pytest.raises(ValueError):
        tunein_uri("s94; rm")
    assert valid_recurrence("WEEKDAYS") and valid_recurrence("ON_135") and not valid_recurrence("ON_9")


def test_security_helpers():
    assert secret_ok(f"Bearer {SECRET}", SECRET)
    assert not secret_ok("Bearer nope", SECRET)
    assert not secret_ok(None, SECRET)
    assert client_ip({"cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "5.6.7.8"}, "x") == "1.2.3.4"
    assert client_ip({"x-forwarded-for": "5.6.7.8, 9.9.9.9"}, "x") == "5.6.7.8"

    t = [0.0]
    rl = RateLimiter(2, window=60, clock=lambda: t[0])
    assert rl.allow("a") and rl.allow("a") and not rl.allow("a")
    assert rl.allow("b")
    t[0] = 61
    assert rl.allow("a")

    g = AuthGuard(2, lockout=100, clock=lambda: t[0])
    g.fail("x")
    assert not g.is_locked("x")
    g.fail("x")
    assert g.is_locked("x")
    t[0] += 101
    assert not g.is_locked("x")


def test_settings_require_strong_secret(monkeypatch):
    monkeypatch.setenv("BRIDGE_SECRET", "kort")
    with pytest.raises(RuntimeError):
        Settings.from_env()
    monkeypatch.setenv("BRIDGE_SECRET", "a" * 40)
    monkeypatch.setenv("SONOS_IPS", "192.168.1.2, 192.168.1.3")
    s = Settings.from_env()
    assert s.fallback_ips == ["192.168.1.2", "192.168.1.3"]


# ---------------------------------------------------------------- API
def test_auth_required(env):
    client, _ = env
    assert client.get("/health").status_code == 200
    assert client.get("/state").status_code == 401
    assert client.get("/state", headers={"Authorization": "Bearer fout"}).status_code == 401


def test_lockout_does_not_block_valid_secret(env):
    client, _ = env
    for _ in range(5):
        client.get("/state", headers={"Authorization": "Bearer fout"})
    assert client.get("/state", headers={"Authorization": "Bearer fout"}).status_code == 429
    assert client.get("/state", headers=H).status_code == 200


def test_rate_limit():
    service = SonosService(FakeBackend(), cache_seconds=0)
    client = TestClient(create_app(Settings(secret=SECRET, rate_per_minute=3), service))
    codes = [client.get("/state", headers=H).status_code for _ in range(4)]
    assert codes == [200, 200, 200, 429]


def test_state(env):
    client, _ = env
    data = client.get("/state", headers=H).json()
    assert [s["name"] for s in data["speakers"]] == ["Keuken", "Woonkamer", "Zolder"]
    wk = next(g for g in data["groups"] if g["id"] == WK)
    assert wk["playback"]["state"] == "playing"
    assert wk["playback"]["track"]["title"] == "Blinding Lights"
    assert wk["playback"]["track"]["spotifyUri"] == "spotify:track:0VjIjW4GlUZAMYd2vXMi3b"
    assert wk["playback"]["track"]["positionMs"] == 61000
    assert wk["playback"]["queuePosition"] == 0


def test_volume_mute_and_group(env):
    client, backend = env
    hh = backend.household
    assert client.post(f"/speakers/{KK}/volume", json={"volume": 42}, headers=H).status_code == 200
    assert hh.speakers[KK].volume == 42
    assert client.post(f"/speakers/{KK}/volume", json={"volume": 101}, headers=H).status_code == 422
    client.post(f"/speakers/{KK}/mute", json={"mute": True}, headers=H)
    assert hh.speakers[KK].mute

    client.post(f"/speakers/{KK}/join", json={"targetId": WK}, headers=H)
    state = client.get("/state", headers=H).json()
    group = next(g for g in state["groups"] if g["id"] == WK)
    assert set(group["memberIds"]) == {WK, KK}
    assert group["name"] == "Woonkamer + Keuken"  # coördinator eerst

    client.post(f"/groups/{WK}/volume", json={"volume": 30}, headers=H)
    group = next(g for g in client.get("/state", headers=H).json()["groups"] if g["id"] == WK)
    assert 29 <= group["volume"] <= 31

    client.post(f"/speakers/{KK}/unjoin", headers=H)
    assert len(client.get("/state", headers=H).json()["groups"]) == 3
    assert client.post(f"/speakers/{KK}/join", json={"targetId": KK}, headers=H).status_code == 400


def test_group_all_and_none(env):
    client, _ = env
    client.post("/groups/all", json={"coordinatorId": WK}, headers=H)
    groups = client.get("/state", headers=H).json()["groups"]
    assert len(groups) == 1 and len(groups[0]["memberIds"]) == 3
    client.post("/groups/none", headers=H)
    assert len(client.get("/state", headers=H).json()["groups"]) == 3


def test_stereo_pair(env):
    client, _ = env
    assert client.post("/pairs", json={"leftId": KK, "rightId": ZL}, headers=H).status_code == 200
    state = client.get("/state", headers=H).json()
    names = [s["name"] for s in state["speakers"]]
    assert "Zolder" not in names  # rechter speaker is onzichtbaar
    keuken = next(s for s in state["speakers"] if s["id"] == KK)
    assert keuken["pair"] == {"role": "L", "partnerId": ZL}
    client.post(f"/pairs/{KK}/separate", headers=H)
    assert len(client.get("/state", headers=H).json()["speakers"]) == 3


def test_transport_seek_playmode(env):
    client, backend = env
    wk = backend.household.speakers[WK]
    client.post(f"/groups/{WK}/transport", json={"action": "toggle"}, headers=H)
    assert wk.transport_state == "PAUSED_PLAYBACK"
    client.post(f"/groups/{WK}/transport", json={"action": "next"}, headers=H)
    assert wk.queue_index == 1
    client.post(f"/groups/{WK}/seek", json={"positionMs": 90000}, headers=H)
    assert wk.position_ms == 90000
    client.post(f"/groups/{WK}/playmode", json={"shuffle": True}, headers=H)
    assert wk.play_mode == "SHUFFLE_NOREPEAT"
    client.post(f"/groups/{WK}/playmode", json={"repeat": "all"}, headers=H)
    assert wk.play_mode == "SHUFFLE"
    assert client.post(f"/groups/{WK}/transport", json={"action": "boom"}, headers=H).status_code == 422


def test_transport_on_member_goes_to_coordinator(env):
    client, backend = env
    client.post(f"/speakers/{KK}/join", json={"targetId": WK}, headers=H)
    client.post(f"/groups/{KK}/transport", json={"action": "pause"}, headers=H)
    assert backend.household.speakers[WK].transport_state == "PAUSED_PLAYBACK"


def test_spotify_play_queue_next(env):
    client, backend = env
    wk = backend.household.speakers[WK]
    r = client.post(
        f"/groups/{WK}/spotify",
        json={"uri": "https://open.spotify.com/album/6wiUBliPe76YAVpNEdidpY", "mode": "play"},
        headers=H,
    )
    assert r.status_code == 200 and r.json()["uri"] == "spotify:album:6wiUBliPe76YAVpNEdidpY"
    assert wk.queue_size == 1 and wk.transport_state == "PLAYING"
    client.post(f"/groups/{WK}/spotify", json={"uri": "spotify:track:AAA", "mode": "queue"}, headers=H)
    client.post(f"/groups/{WK}/spotify", json={"uri": "spotify:track:BBB", "mode": "next"}, headers=H)
    assert backend.sharelinks[-1] == (WK, "spotify:track:BBB", 2, True)
    assert client.post(f"/groups/{WK}/spotify", json={"uri": "javascript:alert(1)xx"}, headers=H).status_code == 400


def test_queue_ops(env):
    client, backend = env
    q = client.get(f"/groups/{WK}/queue", headers=H).json()
    assert [i["title"] for i in q["items"]] == ["Blinding Lights", "Levitating", "Bad Guy"]
    client.post(f"/groups/{WK}/queue/move", json={"fromIndex": 2, "toIndex": 0}, headers=H)
    q = client.get(f"/groups/{WK}/queue", headers=H).json()
    assert q["items"][0]["title"] == "Bad Guy"
    client.post(f"/groups/{WK}/queue/remove", json={"index": 1}, headers=H)
    assert len(client.get(f"/groups/{WK}/queue", headers=H).json()["items"]) == 2
    assert client.post(f"/groups/{WK}/queue/remove", json={"index": 9}, headers=H).status_code == 400
    assert client.post(f"/groups/{WK}/queue/move", json={"fromIndex": 0, "toIndex": 9}, headers=H).status_code == 400
    client.post(f"/groups/{WK}/queue/play", json={"index": 1}, headers=H)
    assert backend.household.speakers[WK].queue_index == 1
    client.post(f"/groups/{WK}/queue/clear", headers=H)
    assert client.get(f"/groups/{WK}/queue", headers=H).json()["items"] == []


def test_favorites_radio(env):
    client, backend = env
    favs = client.get("/favorites", headers=H).json()["items"]
    assert favs[0]["title"] == "NPO Radio 2" and "_obj" not in favs[0]
    client.post(f"/groups/{KK}/favorite", json={"favoriteId": "0"}, headers=H)
    state = client.get("/state", headers=H).json()
    kk = next(g for g in state["groups"] if g["id"] == KK)
    assert kk["playback"]["source"] == "radio"
    assert kk["playback"]["track"]["title"] == "NPO Radio 2"
    assert client.post(f"/groups/{KK}/favorite", json={"favoriteId": "99"}, headers=H).status_code == 404

    assert client.get("/radio/search?q=npo", headers=H).json()["items"][0]["id"] == "s9483"
    client.post(f"/groups/{ZL}/radio", json={"stationId": "s6707", "title": "538"}, headers=H)
    assert backend.household.speakers[ZL].current_uri.startswith("x-sonosapi-stream:s6707")
    assert client.post(f"/groups/{ZL}/radio", json={"stationId": "../x"}, headers=H).status_code == 400


def test_sleep_and_eq(env):
    client, backend = env
    client.post(f"/groups/{WK}/sleep", json={"minutes": 30}, headers=H)
    wk = next(g for g in client.get("/state", headers=H).json()["groups"] if g["id"] == WK)
    assert wk["sleepTimerSeconds"] == 1800
    client.post(f"/groups/{WK}/sleep", json={"minutes": None}, headers=H)
    assert backend.household.speakers[WK].sleep_seconds is None

    eq = client.post(f"/speakers/{WK}/eq", json={"bass": 4, "treble": -2, "loudness": False}, headers=H).json()
    assert eq == {"bass": 4, "treble": -2, "loudness": False, "nightMode": None, "dialogMode": None}
    assert client.post(f"/speakers/{WK}/eq", json={"nightMode": True}, headers=H).status_code == 400
    assert client.post(f"/speakers/{WK}/eq", json={"bass": 11}, headers=H).status_code == 422


def test_alarms(env):
    client, _ = env
    body = {"speakerId": WK, "time": "07:30", "recurrence": "WEEKDAYS", "volume": 15}
    created = client.post("/alarms", json=body, headers=H).json()
    assert created["time"] == "07:30" and created["sound"] == "chime"
    upd = client.put(f"/alarms/{created['id']}", json={**body, "time": "08:00", "favoriteId": "0"}, headers=H).json()
    assert upd["time"] == "08:00" and upd["sound"] == "favorite"
    kept = client.put(
        f"/alarms/{created['id']}", json={**body, "enabled": False, "keepProgram": True}, headers=H
    ).json()
    assert kept["sound"] == "favorite" and kept["enabled"] is False
    assert len(client.get("/alarms", headers=H).json()["items"]) == 1
    assert client.post("/alarms", json={**body, "time": "25:00"}, headers=H).status_code == 422
    assert client.post("/alarms", json={**body, "recurrence": "SOMS"}, headers=H).status_code == 422
    client.delete(f"/alarms/{created['id']}", headers=H)
    assert client.get("/alarms", headers=H).json()["items"] == []


def test_art_proxy_blocks_foreign_hosts(env):
    client, _ = env
    assert client.get("/art?u=http://169.254.169.254/latest", headers=H).status_code == 403
    assert client.get("/art?u=http://192.168.1.21:1400.evil.com/x", headers=H).status_code == 403


def test_unknown_speaker_404(env):
    client, _ = env
    assert client.post("/speakers/RINCON_NOPE/volume", json={"volume": 3}, headers=H).status_code == 404


def test_env_file(tmp_path, monkeypatch):
    from app.config import load_env_file

    f = tmp_path / ".env"
    f.write_text("# uitleg\nBRIDGE_TEST_A=een\nBRIDGE_TEST_B='twee'\n\nBRIDGE_TEST_C=van-env\n")
    monkeypatch.setenv("BRIDGE_TEST_C", "bestaat-al")
    monkeypatch.delenv("BRIDGE_TEST_A", raising=False)
    monkeypatch.delenv("BRIDGE_TEST_B", raising=False)
    load_env_file(str(f))
    import os

    assert os.environ["BRIDGE_TEST_A"] == "een"
    assert os.environ["BRIDGE_TEST_B"] == "twee"
    assert os.environ["BRIDGE_TEST_C"] == "bestaat-al"


def test_from_env_reads_env_file_in_working_dir(tmp_path, monkeypatch):
    (tmp_path / ".env").write_text("BRIDGE_SECRET=" + "z" * 64 + "\nSONOS_IPS=10.0.0.5\n")
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("BRIDGE_SECRET", raising=False)
    monkeypatch.delenv("SONOS_IPS", raising=False)
    s = Settings.from_env()
    assert s.secret == "z" * 64
    assert s.fallback_ips == ["10.0.0.5"]


# ---------------------------------------------------------------- S1 + S2 op hetzelfde wifi
def _mixed():
    from app.fake import FakeSpeaker

    hh = demo_household()  # Woonkamer, Keuken, Zolder op S2
    hh.add(FakeSpeaker("RINCON_BINNEN01400", "Binnen Rechts", "192.168.1.30", household="HH_S1", version="57.19-41110"))
    return hh


def test_expand_households_finds_s1_and_s2():
    from app.backend import expand_households

    hh = _mixed()
    s2_seed = hh.speakers[WK]
    s1_seed = hh.speakers["RINCON_BINNEN01400"]
    uids = {z.uid for z in expand_households([s2_seed, hh.speakers[KK], s1_seed])}
    assert uids == {WK, KK, ZL, "RINCON_BINNEN01400"}
    # alleen een S2-speaker gevonden: dan alleen S2 (vroeger het enige gedrag)
    assert "RINCON_BINNEN01400" not in {z.uid for z in expand_households([s2_seed])}


def test_state_marks_system_and_blocks_cross_grouping():
    service = SonosService(FakeBackend(_mixed()), cache_seconds=0)
    client = TestClient(
        create_app(Settings(secret=SECRET, rate_per_minute=1000), service), raise_server_exceptions=False
    )
    speakers = {s["name"]: s for s in client.get("/state", headers=H).json()["speakers"]}
    assert speakers["Binnen Rechts"]["system"] == "S1"
    assert speakers["Woonkamer"]["system"] == "S2"
    assert speakers["Binnen Rechts"]["household"] != speakers["Woonkamer"]["household"]

    r = client.post("/speakers/RINCON_BINNEN01400/join", json={"targetId": WK}, headers=H)
    assert r.status_code == 400 and "S1 en S2" in r.json()["error"]

    client.post("/groups/all", json={"coordinatorId": WK}, headers=H)
    groups = client.get("/state", headers=H).json()["groups"]
    assert len(groups) == 2  # S2 samen, S1 los
    assert {len(g["memberIds"]) for g in groups} == {3, 1}


def test_system_from_version():
    from app.topology import system_from_version

    assert system_from_version("57.19-41110") == "S1"
    assert system_from_version("85.0-64110") == "S2"
    assert system_from_version(None) is None
    assert system_from_version("onzin") is None


def test_takeover_from_spotify_connect(env):
    client, backend = env
    r = client.post(
        f"/groups/{KK}/takeover",
        json={
            "contextUri": "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M",
            "trackUri": "spotify:track:AAAAAAAAAA",
            "positionMs": 65000,
        },
        headers=H,
    )
    assert r.status_code == 200 and r.json()["context"] == "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"
    kk = backend.household.speakers[KK]
    assert backend.sharelinks[-1][1] == "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"
    assert kk.transport_state == "PLAYING" and kk.position_ms == 65000
    # zonder geldige context (bv. Liked Songs) alleen het nummer
    r = client.post(
        f"/groups/{KK}/takeover",
        json={"contextUri": "spotify:user:max:collection", "trackUri": "spotify:track:BBBBBBBBBB"},
        headers=H,
    )
    assert r.json()["context"] is None and backend.sharelinks[-1][1] == "spotify:track:BBBBBBBBBB"


def test_spotify_failure_gives_hint(env):
    client, backend = env

    def boom(*a, **k):
        raise RuntimeError("UPnP Error 800")

    backend.sharelink = boom
    r = client.post(f"/groups/{WK}/spotify", json={"uri": "spotify:track:AAAAAAAAAA"}, headers=H)
    assert r.status_code == 400 and "S1-app" in r.json()["error"]


def test_upnp_not_now_is_friendly(env):
    client, backend = env
    from soco.exceptions import SoCoUPnPException

    def nope():
        raise SoCoUPnPException("Transition not available", "701", "<xml/>")

    backend.household.speakers[WK].next = nope
    r = client.post(f"/groups/{WK}/transport", json={"action": "next"}, headers=H)
    assert r.status_code == 400 and "nu speelt" in r.json()["error"]


def test_known_speakers_file(tmp_path):
    from app.backend import load_known, save_known

    f = str(tmp_path / "known.json")
    assert load_known(f) == []
    save_known(["10.0.0.2", "10.0.0.3"], f)
    save_known(["10.0.0.4", "10.0.0.2"], f)  # nieuwste eerst, oude blijven bewaard
    assert load_known(f) == ["10.0.0.4", "10.0.0.2", "10.0.0.3"]
    (tmp_path / "kapot.json").write_text("{niet json")
    assert load_known(str(tmp_path / "kapot.json")) == []


def test_speakers_stay_when_a_discovery_round_misses_them():
    backend = FakeBackend(demo_household())
    service = SonosService(backend, cache_seconds=0)
    service.refresh(force=True)
    assert len(service.state()["speakers"]) == 3
    backend.discover = lambda: []  # trage ronde: niets gevonden
    service.refresh(force=True)
    assert len(service.state()["speakers"]) == 3
    service.refresh(force=True, clear_if_empty=True)
    assert service._speakers == {}


def test_s1_rooms_come_first():
    service = SonosService(FakeBackend(_mixed()), cache_seconds=0)
    state = service.state()
    assert state["speakers"][0]["name"] == "Binnen Rechts"
    assert state["groups"][0]["name"] == "Binnen Rechts"
