import { describe, expect, it } from "vitest";

import { NeedsBridge, repeatToModes, SonosCloud, spotifyUriFromObjectId, supportedByCloud } from "@/lib/sonos-cloud";

const GROUPS = {
  groups: [
    { id: "RINCON_WK:12", name: "Woonkamer + 1", coordinatorId: "RINCON_WK", playbackState: "PLAYBACK_STATE_PLAYING", playerIds: ["RINCON_WK", "RINCON_KK"] },
    { id: "RINCON_ZL:3", name: "Zolder", coordinatorId: "RINCON_ZL", playbackState: "PLAYBACK_STATE_IDLE", playerIds: ["RINCON_ZL"] },
  ],
  players: [
    { id: "RINCON_WK", name: "Woonkamer", deviceIds: ["RINCON_WK"] },
    { id: "RINCON_KK", name: "Keuken", deviceIds: ["RINCON_KK"] },
    { id: "RINCON_ZL", name: "Zolder", deviceIds: ["RINCON_ZL", "RINCON_ZR"] },
  ],
};

function fakeCloud() {
  const calls: [string, string, unknown][] = [];
  const responses: Record<string, unknown> = {
    "GET /households": { households: [{ id: "HH1" }] },
    "GET /households/HH1/groups": GROUPS,
    "GET /groups/RINCON_WK:12/playback": {
      playbackState: "PLAYBACK_STATE_PLAYING",
      positionMillis: 42000,
      playModes: { shuffle: true, repeat: true, repeatOne: false },
    },
    "GET /groups/RINCON_WK:12/playbackMetadata": {
      container: { name: "Hot Fuss", type: "album", imageUrl: "https://i.scdn.co/image/abc" },
      currentItem: {
        track: {
          name: "Mr. Brightside",
          artist: { name: "The Killers" },
          album: { name: "Hot Fuss" },
          durationMillis: 222000,
          imageUrl: "http://192.168.1.21:1400/getaa?u=x",
          id: { objectId: "spotify%3atrack%3a003vvx7Niy0yvhvHt4a68B" },
        },
      },
    },
    "GET /groups/RINCON_WK:12/groupVolume": { volume: 30, muted: false },
    "GET /groups/RINCON_ZL:3/playback": { playbackState: "PLAYBACK_STATE_IDLE" },
    "GET /groups/RINCON_ZL:3/playbackMetadata": {
      container: { name: "NPO Radio 2", type: "station" },
      streamInfo: "Nu: Coldplay - Yellow",
    },
    "GET /groups/RINCON_ZL:3/groupVolume": { volume: 15, muted: true },
    "GET /players/RINCON_WK/playerVolume": { volume: 25, muted: false },
    "GET /players/RINCON_KK/playerVolume": { volume: 35, muted: false },
    "GET /players/RINCON_ZL/playerVolume": { volume: 15, muted: true },
    "GET /households/HH1/favorites": { items: [{ id: "7", name: "NPO Radio 2", description: "TuneIn", imageUrl: "http://x" }] },
    "GET /households/HH1/playlists": { playlists: [{ id: "SQ:3", name: "Feestje", trackCount: 40 }] },
  };
  const call = async (method: string, path: string, body?: unknown) => {
    calls.push([method, path, body]);
    const key = `${method} ${path}`;
    if (method === "GET") {
      if (!(key in responses)) throw new Error(`geen nep-antwoord voor ${key}`);
      return responses[key];
    }
    return {};
  };
  return { cloud: new SonosCloud(call), calls };
}

describe("Sonos-cloud", () => {
  it("bouwt dezelfde status als de bridge", async () => {
    const { cloud } = fakeCloud();
    const state = await cloud.state();
    expect(state.speakers.map((s) => s.name)).toEqual(["Keuken", "Woonkamer", "Zolder"]);
    const keuken = state.speakers.find((s) => s.id === "RINCON_KK")!;
    expect(keuken).toMatchObject({ groupId: "RINCON_WK", isCoordinator: false, volume: 35 });
    expect(state.speakers.find((s) => s.id === "RINCON_ZL")!.pair).toEqual({ role: "L", partnerId: "RINCON_ZR" });

    const wk = state.groups.find((g) => g.id === "RINCON_WK")!;
    expect(wk.name).toBe("Woonkamer + Keuken");
    expect(wk.memberIds).toEqual(["RINCON_WK", "RINCON_KK"]);
    expect(wk.playback).toMatchObject({ state: "playing", shuffle: true, repeat: "all", source: "queue" });
    expect(wk.playback.track).toMatchObject({
      title: "Mr. Brightside",
      artist: "The Killers",
      positionMs: 42000,
      durationMs: 222000,
      art: "https://i.scdn.co/image/abc", // http-hoes van de speaker wordt overgeslagen
      spotifyUri: "spotify:track:003vvx7Niy0yvhvHt4a68B",
    });

    const zl = state.groups.find((g) => g.id === "RINCON_ZL")!;
    expect(zl.mute).toBe(true);
    expect(zl.playback.source).toBe("radio");
    expect(zl.playback.track).toMatchObject({ title: "NPO Radio 2", station: "NPO Radio 2", artist: "Nu: Coldplay - Yellow", durationMs: null });
  });

  it("vertaalt opdrachten naar de cloud-groep", async () => {
    const { cloud, calls } = fakeCloud();
    // UI gebruikt de coördinator-ID, ook als je een lid aanspreekt
    await cloud.request("POST", "groups/RINCON_KK/transport", { action: "toggle" });
    expect(calls.at(-1)).toEqual(["POST", "/groups/RINCON_WK:12/playback/togglePlayPause", undefined]);
    await cloud.request("POST", "groups/RINCON_WK/seek", { positionMs: 9000 });
    expect(calls.at(-1)).toEqual(["POST", "/groups/RINCON_WK:12/playback/seek", { positionMillis: 9000 }]);
    await cloud.request("POST", "groups/RINCON_WK/playmode", { repeat: "one" });
    expect(calls.at(-1)?.[2]).toEqual({ playModes: { repeat: false, repeatOne: true } });
    await cloud.request("POST", "groups/RINCON_ZL/volume", { volume: 40 });
    expect(calls.at(-1)).toEqual(["POST", "/groups/RINCON_ZL:3/groupVolume", { volume: 40 }]);
    await cloud.request("POST", "speakers/RINCON_KK/mute", { mute: true });
    expect(calls.at(-1)).toEqual(["POST", "/players/RINCON_KK/playerVolume/mute", { muted: true }]);
  });

  it("groepeert en maakt los", async () => {
    const { cloud, calls } = fakeCloud();
    await cloud.request("POST", "speakers/RINCON_ZL/join", { targetId: "RINCON_WK" });
    expect(calls.at(-1)).toEqual(["POST", "/groups/RINCON_WK:12/groups/modifyGroupMembers", { playerIdsToAdd: ["RINCON_ZL"], playerIdsToRemove: [] }]);
    await cloud.request("POST", "speakers/RINCON_KK/unjoin");
    expect(calls.at(-1)).toEqual(["POST", "/groups/RINCON_WK:12/groups/modifyGroupMembers", { playerIdsToAdd: [], playerIdsToRemove: ["RINCON_KK"] }]);
    await cloud.request("POST", "groups/all", { coordinatorId: "RINCON_ZL" });
    expect(calls.at(-1)).toEqual(["POST", "/groups/RINCON_ZL:3/groups/setGroupMembers", { playerIds: ["RINCON_WK", "RINCON_KK", "RINCON_ZL"] }]);
    const before = calls.length;
    await cloud.request("POST", "groups/none");
    expect(calls.slice(before).filter((c) => c[0] === "POST")).toEqual([["POST", "/groups/RINCON_WK:12/groups/setGroupMembers", { playerIds: ["RINCON_WK"] }]]);
    await expect(cloud.request("POST", "speakers/RINCON_WK/join", { targetId: "RINCON_WK" })).rejects.toThrow("bij zichzelf");
  });

  it("favorieten en playlists", async () => {
    const { cloud, calls } = fakeCloud();
    const favs = (await cloud.request("GET", "favorites")) as { items: { id: string; art: string | null; description: string | null }[] };
    expect(favs.items.map((f) => f.id)).toEqual(["fav:7", "pl:SQ:3"]);
    expect(favs.items[0].art).toBeNull(); // http
    expect(favs.items[1].description).toBe("Sonos-playlist · 40 nummers");
    await cloud.request("POST", "groups/RINCON_ZL/favorite", { favoriteId: "fav:7" });
    expect(calls.at(-1)).toEqual(["POST", "/groups/RINCON_ZL:3/favorites", { favoriteId: "7", action: "REPLACE", playOnCompletion: true }]);
    await cloud.request("POST", "groups/RINCON_ZL/favorite", { favoriteId: "pl:SQ:3" });
    expect(calls.at(-1)).toEqual(["POST", "/groups/RINCON_ZL:3/playlists", { playlistId: "SQ:3", action: "REPLACE", playOnCompletion: true }]);
  });

  it("weigert wat alleen de bridge kan", async () => {
    const { cloud } = fakeCloud();
    await expect(cloud.request("POST", "groups/RINCON_WK/spotify", { uri: "spotify:track:x" })).rejects.toBeInstanceOf(NeedsBridge);
    await expect(cloud.request("GET", "groups/RINCON_WK/queue")).rejects.toBeInstanceOf(NeedsBridge);
    await expect(cloud.request("GET", "alarms")).rejects.toBeInstanceOf(NeedsBridge);
    expect(supportedByCloud("POST", "groups/RINCON_WK/transport")).toBe(true);
    expect(supportedByCloud("POST", "speakers/RINCON_WK/eq")).toBe(false);
    expect(supportedByCloud("POST", "groups/RINCON_WK/sleep")).toBe(false);
    expect(supportedByCloud("GET", "radio/search")).toBe(false);
  });

  it("helpers", () => {
    expect(spotifyUriFromObjectId("x-sonos-spotify:spotify%3atrack%3a4uLU6hMCjMI75M1A2tKUQC?sid=9")).toBe("spotify:track:4uLU6hMCjMI75M1A2tKUQC");
    expect(spotifyUriFromObjectId("song:1065681770")).toBeNull();
    expect(repeatToModes("all")).toEqual({ repeat: true, repeatOne: false });
  });
});
