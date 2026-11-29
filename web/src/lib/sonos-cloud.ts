/**
 * Sonos Control API (cloud). Werkt zonder iets thuis, maar kan minder dan de bridge.
 * Vertaalt dezelfde paden als de bridge naar cloud-aanroepen, zodat de UI niets merkt.
 * Puur: alle netwerk gaat via de meegegeven `call`-functie (testbaar).
 */
import type { BridgeState, Favorite, Group, RepeatMode, Speaker } from "./types";

export const CLOUD_API = "https://api.ws.sonos.com/control/api/v1";

export type CloudCall = (method: string, path: string, body?: unknown) => Promise<unknown>;

export class NeedsBridge extends Error {
  constructor() {
    super("Dit kan alleen als de bridge thuis aan staat (bijv. je MacBook).");
  }
}

export class CloudError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

type CloudGroup = { id: string; name: string; coordinatorId: string; playbackState?: string; playerIds: string[] };
type CloudPlayer = { id: string; name: string; deviceIds?: string[]; capabilities?: string[] };
type CloudGroups = { groups: CloudGroup[]; players: CloudPlayer[] };
type CloudVolume = { volume: number; muted: boolean; fixed?: boolean };
type CloudPlayback = {
  playbackState?: string;
  positionMillis?: number;
  playModes?: { repeat?: boolean; repeatOne?: boolean; shuffle?: boolean };
  availablePlaybackActions?: { canSkip?: boolean; canSeek?: boolean };
};
type CloudTrack = {
  name?: string;
  imageUrl?: string;
  album?: { name?: string };
  artist?: { name?: string };
  durationMillis?: number;
  id?: { objectId?: string; serviceId?: string };
  service?: { name?: string };
};
type CloudMetadata = {
  container?: { name?: string; type?: string; imageUrl?: string; service?: { name?: string } };
  currentItem?: { track?: CloudTrack };
  streamInfo?: string;
};

const STATE_MAP: Record<string, Group["playback"]["state"]> = {
  PLAYBACK_STATE_PLAYING: "playing",
  PLAYBACK_STATE_BUFFERING: "loading",
  PLAYBACK_STATE_PAUSED: "paused",
  PLAYBACK_STATE_IDLE: "stopped",
};

export function repeatFromModes(m?: CloudPlayback["playModes"]): RepeatMode {
  if (m?.repeatOne) return "one";
  if (m?.repeat) return "all";
  return "off";
}

export function repeatToModes(r: RepeatMode): { repeat: boolean; repeatOne: boolean } {
  return { repeat: r === "all", repeatOne: r === "one" };
}

/** Sonos geeft voor Spotify iets als "spotify:track:ID" of "x-sonos-spotify:spotify%3atrack%3aID". */
export function spotifyUriFromObjectId(objectId?: string): string | null {
  if (!objectId) return null;
  const m = /spotify:(track|episode):([A-Za-z0-9]{10,40})/.exec(decodeURIComponent(objectId));
  return m ? `spotify:${m[1]}:${m[2]}` : null;
}

/** Alleen https-afbeeldingen zijn vanaf internet bereikbaar (Sonos geeft vaak http://speaker-ip). */
function httpsOnly(url?: string): string | null {
  return url && url.startsWith("https://") ? url : null;
}

const RADIO_TYPES = new Set(["station", "programmed_radio", "radio"]);

export function buildGroup(g: CloudGroup, playback: CloudPlayback, meta: CloudMetadata, volume: CloudVolume, memberIds: string[], names: Map<string, string>): Group {
  const t = meta.currentItem?.track;
  const isRadio = RADIO_TYPES.has((meta.container?.type ?? "").toLowerCase()) || (!t?.name && !!meta.streamInfo);
  const coordName = names.get(g.coordinatorId) ?? g.name;
  const others = memberIds.filter((id) => id !== g.coordinatorId).map((id) => names.get(id) ?? "?").sort();
  const title = t?.name ?? (isRadio ? (meta.container?.name ?? null) : null);
  return {
    id: g.coordinatorId,
    coordinatorId: g.coordinatorId,
    name: [coordName, ...others].join(" + "),
    memberIds,
    volume: volume.volume,
    mute: volume.muted,
    sleepTimerSeconds: null,
    playback: {
      state: STATE_MAP[playback.playbackState ?? g.playbackState ?? ""] ?? "stopped",
      source: isRadio ? "radio" : meta.container ? "queue" : "none",
      shuffle: !!playback.playModes?.shuffle,
      repeat: repeatFromModes(playback.playModes),
      queuePosition: null,
      track: title
        ? {
            title,
            artist: isRadio ? (meta.streamInfo ?? t?.artist?.name ?? null) : (t?.artist?.name ?? null),
            album: t?.album?.name ?? null,
            station: isRadio ? (meta.container?.name ?? null) : null,
            art: httpsOnly(t?.imageUrl) ?? httpsOnly(meta.container?.imageUrl),
            durationMs: isRadio ? null : (t?.durationMillis ?? null),
            positionMs: isRadio ? null : (playback.positionMillis ?? null),
            spotifyUri: spotifyUriFromObjectId(t?.id?.objectId),
          }
        : null,
    },
  };
}

export class SonosCloud {
  private householdId: string | null;

  constructor(
    private call: CloudCall,
    householdId?: string | null,
  ) {
    this.householdId = householdId ?? null;
  }

  private async household(): Promise<string> {
    if (this.householdId) return this.householdId;
    const data = (await this.call("GET", "/households")) as { households?: { id: string }[] };
    const id = data.households?.[0]?.id;
    if (!id) throw new CloudError("Geen Sonos-huishouden gevonden op dit account", 404);
    this.householdId = id;
    return id;
  }

  private async groups(): Promise<CloudGroups> {
    const hh = await this.household();
    return (await this.call("GET", `/households/${hh}/groups`)) as CloudGroups;
  }

  /** UI gebruikt de coördinator-ID als groep-ID; de cloud heeft een eigen groep-ID. */
  private async cloudGroupFor(id: string): Promise<{ group: CloudGroup; all: CloudGroups }> {
    const all = await this.groups();
    const group = all.groups.find((g) => g.coordinatorId === id || g.id === id || g.playerIds.includes(id));
    if (!group) throw new CloudError("Kamer niet gevonden", 404);
    return { group, all };
  }

  async state(): Promise<BridgeState> {
    const all = await this.groups();
    const household = this.householdId;
    const names = new Map(all.players.map((p) => [p.id, p.name]));
    const playerGroup = new Map<string, CloudGroup>();
    for (const g of all.groups) for (const pid of g.playerIds) playerGroup.set(pid, g);

    const [groups, volumes] = await Promise.all([
      Promise.all(
        all.groups.map(async (g) => {
          const [pb, meta, vol] = await Promise.all([
            this.call("GET", `/groups/${g.id}/playback`).catch(() => ({})) as Promise<CloudPlayback>,
            this.call("GET", `/groups/${g.id}/playbackMetadata`).catch(() => ({})) as Promise<CloudMetadata>,
            this.call("GET", `/groups/${g.id}/groupVolume`).catch(() => ({ volume: 0, muted: false })) as Promise<CloudVolume>,
          ]);
          return buildGroup(g, pb, meta, vol, g.playerIds, names);
        }),
      ),
      Promise.all(
        all.players.map(
          (p) => this.call("GET", `/players/${p.id}/playerVolume`).catch(() => ({ volume: 0, muted: false })) as Promise<CloudVolume>,
        ),
      ),
    ]);

    const speakers: Speaker[] = all.players
      .map((p, i) => {
        const g = playerGroup.get(p.id);
        const bonded = (p.deviceIds ?? []).filter((d) => d !== p.id);
        return {
          id: p.id,
          name: p.name,
          ip: "",
          model: "Sonos",
          volume: volumes[i].volume,
          mute: volumes[i].muted,
          groupId: g?.coordinatorId ?? p.id,
          isCoordinator: g?.coordinatorId === p.id,
          pair: bonded.length === 1 ? { role: "L" as const, partnerId: bonded[0] } : null,
          household,
          system: null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    groups.sort((a, b) => a.name.localeCompare(b.name));
    return { speakers, groups, updatedAt: Date.now() / 1000 };
  }

  async favorites(): Promise<{ items: Favorite[] }> {
    const hh = await this.household();
    const [favs, lists] = await Promise.all([
      this.call("GET", `/households/${hh}/favorites`).catch(() => ({ items: [] })) as Promise<{
        items?: { id: string; name: string; description?: string; imageUrl?: string; service?: { name?: string } }[];
      }>,
      this.call("GET", `/households/${hh}/playlists`).catch(() => ({ playlists: [] })) as Promise<{
        playlists?: { id: string; name: string; trackCount?: number }[];
      }>,
    ]);
    return {
      items: [
        ...(favs.items ?? []).map((f) => ({
          id: `fav:${f.id}`,
          title: f.name,
          description: f.description ?? f.service?.name ?? null,
          art: httpsOnly(f.imageUrl),
        })),
        ...(lists.playlists ?? []).map((p) => ({
          id: `pl:${p.id}`,
          title: p.name,
          description: `Sonos-playlist${p.trackCount ? ` · ${p.trackCount} nummers` : ""}`,
          art: null,
        })),
      ],
    };
  }

  /** Voert een bridge-pad uit via de cloud. Gooit NeedsBridge voor wat de cloud niet kan. */
  async request(method: string, path: string, body: Record<string, unknown> = {}): Promise<unknown> {
    const parts = path.split("/");
    const ok = { ok: true };
    if (method === "GET" && path === "state") return this.state();
    if (method === "POST" && path === "rediscover") return this.state();
    if (method === "GET" && path === "favorites") return this.favorites();

    if (method === "POST" && path === "groups/all") {
      const all = await this.groups();
      const target = body.coordinatorId
        ? all.groups.find((g) => g.playerIds.includes(String(body.coordinatorId)))
        : (all.groups.find((g) => g.playbackState === "PLAYBACK_STATE_PLAYING") ?? all.groups[0]);
      if (!target) throw new CloudError("Geen kamers gevonden", 404);
      await this.call("POST", `/groups/${target.id}/groups/setGroupMembers`, { playerIds: all.players.map((p) => p.id) });
      return ok;
    }
    if (method === "POST" && path === "groups/none") {
      const all = await this.groups();
      for (const g of all.groups) {
        if (g.playerIds.length > 1) {
          await this.call("POST", `/groups/${g.id}/groups/setGroupMembers`, { playerIds: [g.coordinatorId] });
        }
      }
      return ok;
    }

    if (parts[0] === "speakers" && method === "POST") {
      const id = parts[1];
      switch (parts[2]) {
        case "volume":
          await this.call("POST", `/players/${id}/playerVolume`, { volume: Number(body.volume) });
          return ok;
        case "mute":
          await this.call("POST", `/players/${id}/playerVolume/mute`, { muted: Boolean(body.mute) });
          return ok;
        case "join": {
          if (String(body.targetId) === id) throw new CloudError("Een speaker kan niet bij zichzelf", 400);
          const { group } = await this.cloudGroupFor(String(body.targetId));
          await this.call("POST", `/groups/${group.id}/groups/modifyGroupMembers`, { playerIdsToAdd: [id], playerIdsToRemove: [] });
          return ok;
        }
        case "unjoin": {
          const { group } = await this.cloudGroupFor(id);
          if (group.playerIds.length > 1) {
            await this.call("POST", `/groups/${group.id}/groups/modifyGroupMembers`, { playerIdsToAdd: [], playerIdsToRemove: [id] });
          }
          return ok;
        }
      }
    }

    if (parts[0] === "groups" && method === "POST") {
      const action = parts.slice(2).join("/");
      const { group } = await this.cloudGroupFor(parts[1]);
      const g = `/groups/${group.id}`;
      switch (action) {
        case "volume":
          await this.call("POST", `${g}/groupVolume`, { volume: Number(body.volume) });
          return ok;
        case "mute":
          await this.call("POST", `${g}/groupVolume/mute`, { muted: Boolean(body.mute) });
          return ok;
        case "transport": {
          const map: Record<string, string> = {
            toggle: "togglePlayPause",
            play: "play",
            pause: "pause",
            stop: "pause",
            next: "skipToNextTrack",
            previous: "skipToPreviousTrack",
          };
          const cmd = map[String(body.action)];
          if (!cmd) throw new CloudError("Onbekende actie", 400);
          await this.call("POST", `${g}/playback/${cmd}`);
          return ok;
        }
        case "seek":
          await this.call("POST", `${g}/playback/seek`, { positionMillis: Number(body.positionMs) });
          return ok;
        case "playmode": {
          const modes: Record<string, boolean> = {};
          if (typeof body.shuffle === "boolean") modes.shuffle = body.shuffle;
          if (body.repeat === "off" || body.repeat === "all" || body.repeat === "one") Object.assign(modes, repeatToModes(body.repeat));
          await this.call("POST", `${g}/playback/playMode`, { playModes: modes });
          return ok;
        }
        case "favorite": {
          const fid = String(body.favoriteId ?? "");
          if (fid.startsWith("pl:")) {
            await this.call("POST", `${g}/playlists`, { playlistId: fid.slice(3), action: "REPLACE", playOnCompletion: true });
          } else {
            await this.call("POST", `${g}/favorites`, { favoriteId: fid.replace(/^fav:/, ""), action: "REPLACE", playOnCompletion: true });
          }
          return ok;
        }
      }
    }
    throw new NeedsBridge();
  }
}

/** Welke bridge-paden de cloud ook kan (rest vraagt de bridge). */
export function supportedByCloud(method: string, path: string): boolean {
  const m = method.toUpperCase();
  if (m === "GET") return path === "state" || path === "favorites";
  if (m !== "POST") return false;
  if (path === "rediscover" || path === "groups/all" || path === "groups/none") return true;
  if (/^speakers\/[^/]+\/(volume|mute|join|unjoin)$/.test(path)) return true;
  return /^groups\/[^/]+\/(volume|mute|transport|seek|playmode|favorite)$/.test(path);
}
