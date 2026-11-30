import { beforeEach, describe, expect, it } from "vitest";

import { daysToRecurrence } from "@/components/More";
import { spotifyErrorCode } from "@/lib/errors";
import { artUrl, clamp, formatDuration, formatRecurrence, formatSleep, pickImage } from "@/lib/format";
import { mockBridge, resetMockBridge } from "@/lib/mock-bridge";
import { OVERRIDE_MS, prune, resolve, setOverride } from "@/lib/optimistic";
import { BRIDGE_RULES, isAllowed, SPOTIFY_RULES } from "@/lib/routes";
import { codeChallenge, randomString, seal, unseal } from "@/lib/server/crypto";
import { parseAllowed } from "@/lib/server/env";
import type { BridgeState, SonosQueue } from "@/lib/types";

describe("format", () => {
  it("tijden", () => {
    expect(formatDuration(201_000)).toBe("3:21");
    expect(formatDuration(3_723_000)).toBe("1:02:03");
    expect(formatDuration(null)).toBe("–:––");
    expect(formatSleep(null)).toBeNull();
    expect(formatSleep(1790)).toBe("30 min");
    expect(formatSleep(5400)).toBe("1 u 30 min");
  });

  it("herhaling", () => {
    expect(formatRecurrence("WEEKDAYS")).toBe("Werkdagen");
    expect(formatRecurrence("ON_06")).toBe("za, zo");
    expect(formatRecurrence("ON_135")).toBe("ma, wo, vr");
    expect(daysToRecurrence([1, 2, 3, 4, 5])).toBe("WEEKDAYS");
    expect(daysToRecurrence([0, 6])).toBe("WEEKENDS");
    expect(daysToRecurrence([0, 1, 2, 3, 4, 5, 6])).toBe("DAILY");
    expect(daysToRecurrence([3, 1])).toBe("ON_13");
    expect(daysToRecurrence([])).toBe("ONCE");
  });

  it("afbeeldingen", () => {
    const imgs = [
      { url: "big", width: 640 },
      { url: "small", width: 64 },
      { url: "mid", width: 300 },
    ];
    expect(pickImage(imgs, 160)).toBe("mid");
    expect(pickImage(imgs, 1000)).toBe("big");
    expect(pickImage([], 100)).toBeNull();
    expect(artUrl("https://i.scdn.co/x")).toBe("https://i.scdn.co/x");
    expect(artUrl("http://192.168.1.2:1400/getaa?u=x")).toBe("/api/bridge/art?u=http%3A%2F%2F192.168.1.2%3A1400%2Fgetaa%3Fu%3Dx");
    expect(artUrl("javascript:alert(1)")).toBeNull();
    expect(clamp(120, 0, 100)).toBe(100);
  });
});

describe("optimistic UI", () => {
  it("toont de lokale waarde tot de server hem bevestigt", () => {
    let o = setOverride({}, "spk:a:volume", 40, 1000);
    expect(resolve(o, "spk:a:volume", 20, 1100)).toBe(40);
    o = prune(o, { "spk:a:volume": 20 }, 1100);
    expect(resolve(o, "spk:a:volume", 20, 1100)).toBe(40);
    o = prune(o, { "spk:a:volume": 40 }, 1200);
    expect(o).toEqual({});
  });

  it("vervalt na een paar seconden", () => {
    const o = setOverride({}, "k", true, 0);
    expect(resolve(o, "k", false, OVERRIDE_MS + 1)).toBe(false);
    expect(prune(o, {}, OVERRIDE_MS + 1)).toEqual({});
  });
});

describe("foutmeldingen", () => {
  it("vertaalt Spotify-fouten", () => {
    expect(spotifyErrorCode(403, { error: { reason: "PREMIUM_REQUIRED", message: "x" } })).toBe("premium_required");
    expect(spotifyErrorCode(404, { error: { reason: "NO_ACTIVE_DEVICE", message: "Player command failed: No active device found" } })).toBe("no_active_device");
    expect(spotifyErrorCode(403, { error: { message: "Player command failed: Restriction violated" } })).toBe("not_allowed_now");
    expect(spotifyErrorCode(403, { error: { message: "Cannot control restricted device" } })).toBe("restricted_device");
    expect(spotifyErrorCode(401, null)).toBe("token_expired");
    expect(spotifyErrorCode(429, null)).toBe("rate_limited");
    expect(spotifyErrorCode(500, null)).toBe("spotify_error");
  });
});

describe("toegestane paden", () => {
  it("bridge", () => {
    expect(isAllowed(BRIDGE_RULES, "GET", "state")).toBe(true);
    expect(isAllowed(BRIDGE_RULES, "POST", "speakers/RINCON_ABC01400/volume")).toBe(true);
    expect(isAllowed(BRIDGE_RULES, "POST", "groups/RINCON_ABC01400/queue/move")).toBe(true);
    expect(isAllowed(BRIDGE_RULES, "DELETE", "alarms/12")).toBe(true);
    expect(isAllowed(BRIDGE_RULES, "GET", "speakers/RINCON_ABC/volume")).toBe(false);
    expect(isAllowed(BRIDGE_RULES, "POST", "../../etc/passwd")).toBe(false);
    expect(isAllowed(BRIDGE_RULES, "GET", "health")).toBe(false);
  });

  it("spotify", () => {
    expect(isAllowed(SPOTIFY_RULES, "PUT", "me/player/play")).toBe(true);
    expect(isAllowed(SPOTIFY_RULES, "GET", "playlists/37i9dQZF1DXcBWIGoYBM5M/items")).toBe(true);
    expect(isAllowed(SPOTIFY_RULES, "DELETE", "me/tracks")).toBe(false);
    expect(isAllowed(SPOTIFY_RULES, "PUT", "me/following")).toBe(false);
    expect(isAllowed(SPOTIFY_RULES, "GET", "users/max/playlists")).toBe(false);
  });
});

describe("sessie en PKCE", () => {
  it("versleutelt en ontsleutelt", async () => {
    const secret = "x".repeat(40);
    const token = await seal({ userId: "max" }, secret, 60);
    expect(token.split(".")).toHaveLength(5); // JWE compact
    expect(await unseal<{ userId: string }>(token, secret)).toMatchObject({ userId: "max" });
    expect(await unseal(token, "y".repeat(40))).toBeNull();
    expect(await unseal("rommel", secret)).toBeNull();
  });

  it("maakt een geldige S256 challenge", async () => {
    // voorbeeld uit RFC 7636, appendix B
    expect(await codeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    expect(randomString(32)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("leest de allowlist", () => {
    expect([...parseAllowed(" max, spotify:user:lisa\nsam  ")]).toEqual(["max", "lisa", "sam"]);
    expect(parseAllowed(undefined).size).toBe(0);
  });
});

describe("mock-bridge", () => {
  beforeEach(() => resetMockBridge());
  const call = (method: string, path: string, body: Record<string, unknown> = {}, q = "") =>
    mockBridge(method, path, new URLSearchParams(q), body);
  const state = () => call("GET", "state").data as BridgeState;

  it("geeft 3 kamers met de woonkamer spelend", () => {
    const s = state();
    expect(s.speakers.map((x) => x.name)).toEqual(["Keuken", "Woonkamer", "Zolder"]);
    const wk = s.groups.find((g) => g.id === "RINCON_WOONKAMER")!;
    expect(wk.playback.state).toBe("playing");
    expect(wk.playback.track?.title).toBe("Blinding Lights");
  });

  it("groepeert, losmaakt en alles samen", () => {
    call("POST", "speakers/RINCON_KEUKEN/join", { targetId: "RINCON_WOONKAMER" });
    let wk = state().groups.find((g) => g.id === "RINCON_WOONKAMER")!;
    expect(wk.memberIds.sort()).toEqual(["RINCON_KEUKEN", "RINCON_WOONKAMER"]);
    expect(wk.name).toBe("Woonkamer + Keuken");
    call("POST", "speakers/RINCON_KEUKEN/unjoin");
    expect(state().groups).toHaveLength(3);
    call("POST", "groups/all", { coordinatorId: "RINCON_ZOLDER" });
    expect(state().groups).toHaveLength(1);
    call("POST", "groups/none");
    expect(state().groups).toHaveLength(3);
    wk = state().groups.find((g) => g.id === "RINCON_WOONKAMER")!;
    expect(wk.playback.track?.title).toBe("Blinding Lights");
  });

  it("volume, stereopaar en EQ", () => {
    expect(call("POST", "speakers/RINCON_KEUKEN/volume", { volume: 150 }).status).toBe(422);
    call("POST", "speakers/RINCON_KEUKEN/volume", { volume: 55 });
    expect(state().speakers.find((x) => x.id === "RINCON_KEUKEN")!.volume).toBe(55);
    call("POST", "pairs", { leftId: "RINCON_KEUKEN", rightId: "RINCON_ZOLDER" });
    expect(state().speakers.map((x) => x.name)).toEqual(["Keuken", "Woonkamer"]);
    expect(state().speakers[0].pair).toEqual({ role: "L", partnerId: "RINCON_ZOLDER" });
    call("POST", "pairs/RINCON_KEUKEN/separate");
    expect(state().speakers).toHaveLength(3);
    expect(call("POST", "speakers/RINCON_KEUKEN/eq", { bass: 3 }).data).toMatchObject({ bass: 3 });
    expect(call("POST", "speakers/RINCON_KEUKEN/eq", { nightMode: true }).status).toBe(400);
  });

  it("wachtrij en Spotify", () => {
    const g = "groups/RINCON_WOONKAMER";
    call("POST", `${g}/queue/move`, { fromIndex: 3, toIndex: 0 });
    let q = call("GET", `${g}/queue`).data as SonosQueue;
    expect(q.items[0].title).toBe("Heat Waves");
    expect(q.currentIndex).toBe(1); // het spelende nummer schoof mee
    call("POST", `${g}/queue/remove`, { index: 0 });
    q = call("GET", `${g}/queue`).data as SonosQueue;
    expect(q.items).toHaveLength(3);
    expect(q.items.map((i) => i.index)).toEqual([0, 1, 2]);
    expect(call("POST", `${g}/spotify`, { uri: "javascript:x" }).status).toBe(400);
    call("POST", `${g}/spotify`, { uri: "spotify:track:abcdefgh12", mode: "next" });
    q = call("GET", `${g}/queue`).data as SonosQueue;
    expect(q.items[1].spotifyUri).toBe("spotify:track:abcdefgh12");
    call("POST", `${g}/spotify`, { uri: "spotify:album:abcdefgh12", mode: "play" });
    expect((call("GET", `${g}/queue`).data as SonosQueue).items).toHaveLength(1);
  });

  it("transport, radio, slaaptimer, wekkers", () => {
    const g = "groups/RINCON_ZOLDER";
    call("POST", `${g}/radio`, { stationId: "s9483", title: "NPO Radio 2" });
    let z = state().groups.find((x) => x.id === "RINCON_ZOLDER")!;
    expect(z.playback.source).toBe("radio");
    expect(z.playback.track?.title).toBe("NPO Radio 2");
    call("POST", `${g}/transport`, { action: "toggle" });
    z = state().groups.find((x) => x.id === "RINCON_ZOLDER")!;
    expect(z.playback.state).toBe("paused");
    call("POST", `${g}/sleep`, { minutes: 30 });
    z = state().groups.find((x) => x.id === "RINCON_ZOLDER")!;
    expect(z.sleepTimerSeconds).toBeGreaterThan(1790);
    const alarm = call("POST", "alarms", { speakerId: "RINCON_ZOLDER", time: "07:00", recurrence: "WEEKDAYS" }).data as { id: string };
    expect(call("PUT", `alarms/${alarm.id}`, { speakerId: "RINCON_ZOLDER", time: "25:00" }).status).toBe(422);
    expect((call("GET", "alarms").data as { items: unknown[] }).items).toHaveLength(1);
    call("DELETE", `alarms/${alarm.id}`);
    expect((call("GET", "alarms").data as { items: unknown[] }).items).toHaveLength(0);
  });
});

describe("vastzetten", () => {
  it("zet aan, uit en houdt de nieuwste vooraan", async () => {
    const { togglePin } = await import("@/lib/client/pins");
    type Pin = Parameters<typeof togglePin>[1];
    const a: Pin = { uri: "spotify:playlist:a", id: "a", kind: "playlist", name: "A", image: null };
    const b: Pin = { uri: "spotify:album:b", id: "b", kind: "album", name: "B", image: null };
    let pins = togglePin([], a);
    pins = togglePin(pins, b);
    expect(pins.map((p) => p.id)).toEqual(["b", "a"]);
    pins = togglePin(pins, a);
    expect(pins.map((p) => p.id)).toEqual(["b"]);
    const many: Pin[] = Array.from({ length: 30 }, (_, i) => ({ ...a, uri: `u${i}`, id: `${i}` }));
    expect(many.reduce<Pin[]>((acc, p) => togglePin(acc, p), [])).toHaveLength(24);
  });
});
