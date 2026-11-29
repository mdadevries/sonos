/**
 * Nep-bridge zodat de web-app werkt zonder speakers (BRIDGE_URL=mock).
 * Gedraagt zich als de echte bridge: zelfde paden, zelfde antwoorden.
 */
import type { Alarm, BridgeState, Eq, Favorite, Group, QueueItem, RepeatMode, Speaker } from "./types";

type MockSpeaker = {
  id: string;
  name: string;
  ip: string;
  model: string;
  volume: number;
  mute: boolean;
  coord: string;
  visible: boolean;
  eq: Eq;
};

type MockGroupPlayback = {
  queue: QueueItem[];
  index: number;
  state: "playing" | "paused" | "stopped";
  basePos: number;
  startedAt: number;
  shuffle: boolean;
  repeat: RepeatMode;
  radio: string | null;
  sleepUntil: number | null;
};

const ART = (seed: string) => `https://picsum.photos/seed/${encodeURIComponent(seed)}/300/300`;

const DEMO_TRACKS: Omit<QueueItem, "index">[] = [
  { title: "Blinding Lights", artist: "The Weeknd", album: "After Hours", art: ART("after-hours"), spotifyUri: "spotify:track:0VjIjW4GlUZAMYd2vXMi3b" },
  { title: "Levitating", artist: "Dua Lipa", album: "Future Nostalgia", art: ART("future-nostalgia"), spotifyUri: "spotify:track:463CkQjx2Zk1yXoBuierM9" },
  { title: "Bad Guy", artist: "Billie Eilish", album: "When We All Fall Asleep", art: ART("bad-guy"), spotifyUri: "spotify:track:2Fxmhks0bxGSBdJ92vM42m" },
  { title: "Heat Waves", artist: "Glass Animals", album: "Dreamland", art: ART("dreamland"), spotifyUri: "spotify:track:02MWAaffLxlfxAUY7c5dvx" },
];
const TRACK_MS = 210_000;

const FAVORITES: (Favorite & { radio?: string })[] = [
  { id: "0", title: "NPO Radio 2", description: "Radio", art: null, radio: "NPO Radio 2" },
  { id: "1", title: "Qmusic", description: "Radio", art: null, radio: "Qmusic" },
  { id: "2", title: "Vrijdagmiddag", description: "Spotify-playlist", art: ART("vrijdag") },
];

type Store = {
  speakers: Map<string, MockSpeaker>;
  playback: Map<string, MockGroupPlayback>;
  pairs: Map<string, string>;
  alarms: Alarm[];
  nextAlarm: number;
};

function freshPlayback(): MockGroupPlayback {
  return { queue: [], index: 0, state: "stopped", basePos: 0, startedAt: Date.now(), shuffle: false, repeat: "off", radio: null, sleepUntil: null };
}

function createStore(): Store {
  const eq = (): Eq => ({ bass: 0, treble: 0, loudness: true, nightMode: null, dialogMode: null });
  const mk = (id: string, name: string, ip: string, model = "Play:5"): MockSpeaker => ({
    id, name, ip, model, volume: 22, mute: false, coord: id, visible: true, eq: eq(),
  });
  const speakers = new Map<string, MockSpeaker>([
    ["RINCON_WOONKAMER", mk("RINCON_WOONKAMER", "Woonkamer", "192.168.1.21")],
    ["RINCON_KEUKEN", mk("RINCON_KEUKEN", "Keuken", "192.168.1.22")],
    ["RINCON_ZOLDER", mk("RINCON_ZOLDER", "Zolder", "192.168.1.23", "Play:3")],
  ]);
  const playback = new Map<string, MockGroupPlayback>();
  for (const id of speakers.keys()) playback.set(id, freshPlayback());
  const wk = playback.get("RINCON_WOONKAMER")!;
  wk.queue = DEMO_TRACKS.map((t, index) => ({ ...t, index }));
  wk.state = "playing";
  wk.basePos = 42_000;
  return { speakers, playback, pairs: new Map(), alarms: [], nextAlarm: 1 };
}

const g = globalThis as unknown as { __mockBridge?: Store };
function store(): Store {
  if (!g.__mockBridge) g.__mockBridge = createStore();
  return g.__mockBridge;
}

export function resetMockBridge(): void {
  g.__mockBridge = createStore();
}

class MockError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function speaker(s: Store, id: string): MockSpeaker {
  const sp = s.speakers.get(id);
  if (!sp) throw new MockError(404, "Speaker niet gevonden");
  return sp;
}

function coordOf(s: Store, id: string): MockSpeaker {
  return speaker(s, speaker(s, id).coord);
}

function pb(s: Store, groupId: string): MockGroupPlayback {
  const c = coordOf(s, groupId);
  let p = s.playback.get(c.id);
  if (!p) {
    p = freshPlayback();
    s.playback.set(c.id, p);
  }
  return p;
}

function position(p: MockGroupPlayback): number {
  if (p.state !== "playing") return p.basePos;
  return p.basePos + (Date.now() - p.startedAt);
}

function tick(p: MockGroupPlayback) {
  // tracks laten doorlopen zodat de demo "leeft"
  if (p.radio || p.state !== "playing" || p.queue.length === 0) return;
  let pos = position(p);
  while (pos >= TRACK_MS) {
    pos -= TRACK_MS;
    if (p.repeat === "one") continue;
    if (p.index < p.queue.length - 1) p.index += 1;
    else if (p.repeat === "all") p.index = 0;
    else {
      p.state = "stopped";
      pos = 0;
      break;
    }
  }
  p.basePos = pos;
  p.startedAt = Date.now();
  if (p.sleepUntil && p.sleepUntil < Date.now()) {
    p.state = "paused";
    p.sleepUntil = null;
  }
}

function setPlaying(p: MockGroupPlayback, playing: boolean) {
  p.basePos = position(p);
  p.startedAt = Date.now();
  p.state = playing ? "playing" : "paused";
}

function reindex(q: QueueItem[]): QueueItem[] {
  return q.map((item, index) => ({ ...item, index }));
}

function buildState(s: Store): BridgeState {
  const visible = [...s.speakers.values()].filter((x) => x.visible);
  const pairOf = (id: string): Speaker["pair"] => {
    for (const [l, r] of s.pairs) {
      if (l === id) return { role: "L", partnerId: r };
      if (r === id) return { role: "R", partnerId: l };
    }
    return null;
  };
  const speakers: Speaker[] = visible
    .map((x) => ({
      id: x.id, name: x.name, ip: x.ip, model: x.model, volume: x.volume, mute: x.mute,
      groupId: x.coord, isCoordinator: x.coord === x.id, pair: pairOf(x.id),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const groups: Group[] = [];
  for (const coordId of new Set(visible.map((x) => x.coord))) {
    const coord = speaker(s, coordId);
    const members = visible.filter((x) => x.coord === coordId);
    const p = pb(s, coordId);
    tick(p);
    const item = p.queue[p.index];
    const names = [coord.name, ...members.filter((m) => m.id !== coordId).map((m) => m.name).sort()];
    groups.push({
      id: coordId,
      coordinatorId: coordId,
      name: names.join(" + "),
      memberIds: members.map((m) => m.id),
      volume: Math.round(members.reduce((a, m) => a + m.volume, 0) / members.length),
      mute: members.every((m) => m.mute),
      sleepTimerSeconds: p.sleepUntil ? Math.max(0, Math.round((p.sleepUntil - Date.now()) / 1000)) : null,
      playback: {
        state: p.queue.length === 0 && !p.radio ? "stopped" : p.state,
        source: p.radio ? "radio" : p.queue.length ? "queue" : "none",
        shuffle: p.shuffle,
        repeat: p.repeat,
        queuePosition: p.radio || !p.queue.length ? null : p.index,
        track: p.radio
          ? { title: p.radio, artist: null, album: null, station: p.radio, art: null, durationMs: null, positionMs: null, spotifyUri: null }
          : item
            ? { title: item.title, artist: item.artist, album: item.album, station: null, art: item.art, durationMs: TRACK_MS, positionMs: Math.round(position(p)), spotifyUri: item.spotifyUri }
            : null,
      },
    });
  }
  groups.sort((a, b) => a.name.localeCompare(b.name));
  return { speakers, groups, updatedAt: Date.now() / 1000 };
}

type Body = Record<string, unknown>;
const num = (v: unknown, min: number, max: number): number => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new MockError(422, "Ongeldige waarde");
  return Math.round(n);
};

function spotifyItem(uri: string): Omit<QueueItem, "index"> {
  const kind = uri.split(":")[1] ?? "track";
  const label = { track: "Nummer", album: "Album", playlist: "Playlist", episode: "Aflevering", show: "Podcast" }[kind] ?? "Spotify";
  return { title: `${label} van Spotify`, artist: uri, album: null, art: ART(uri), spotifyUri: uri };
}

const OK = { ok: true };

export function mockBridge(method: string, path: string, query: URLSearchParams, body: Body): { status: number; data: unknown } {
  const s = store();
  try {
    return { status: 200, data: route(s, method.toUpperCase(), path, query, body) };
  } catch (e) {
    if (e instanceof MockError) return { status: e.status, data: { error: e.message } };
    return { status: 500, data: { error: "Mock-fout" } };
  }
}

function route(s: Store, method: string, path: string, query: URLSearchParams, body: Body): unknown {
  const parts = path.split("/");
  if (method === "GET" && path === "state") return buildState(s);
  if (method === "POST" && path === "rediscover") return buildState(s);
  if (method === "GET" && path === "favorites") return { items: FAVORITES.map((f) => ({ id: f.id, title: f.title, description: f.description, art: f.art })) };
  if (method === "GET" && path === "radio/search") {
    const q = (query.get("q") ?? "").toLowerCase();
    const all = [
      { id: "s9483", title: "NPO Radio 2", subtitle: "Hilversum", art: null },
      { id: "s6707", title: "Radio 538", subtitle: "Hits", art: null },
      { id: "s87683", title: "Qmusic", subtitle: "Non-stop hits", art: null },
      { id: "s2398", title: "NPO 3FM", subtitle: "Serious Radio", art: null },
    ];
    return { items: all.filter((x) => x.title.toLowerCase().includes(q) || q.length < 2) };
  }
  if (method === "GET" && path === "alarms") return { items: [...s.alarms].sort((a, b) => a.time.localeCompare(b.time)) };
  if (method === "POST" && path === "alarms") return saveAlarm(s, body);
  if (parts[0] === "alarms" && parts.length === 2) {
    const idx = s.alarms.findIndex((a) => a.id === parts[1]);
    if (idx < 0) throw new MockError(404, "Wekker niet gevonden");
    if (method === "PUT") return saveAlarm(s, body, parts[1]);
    if (method === "DELETE") {
      s.alarms.splice(idx, 1);
      return OK;
    }
  }
  if (method === "POST" && path === "groups/all") {
    const visible = [...s.speakers.values()].filter((x) => x.visible);
    const master = body.coordinatorId ? coordOf(s, String(body.coordinatorId)) : coordOf(s, visible[0].id);
    for (const sp of s.speakers.values()) sp.coord = master.id;
    return OK;
  }
  if (method === "POST" && path === "groups/none") {
    for (const sp of s.speakers.values()) if (sp.visible) sp.coord = sp.id;
    for (const [l, r] of s.pairs) speaker(s, r).coord = l;
    return OK;
  }
  if (method === "POST" && path === "pairs") {
    const left = speaker(s, String(body.leftId));
    const right = speaker(s, String(body.rightId));
    if (left.id === right.id) throw new MockError(400, "Kies twee verschillende speakers");
    if ([...s.pairs.entries()].flat().some((x) => x === left.id || x === right.id))
      throw new MockError(502, "Een van de speakers zit al in een stereopaar");
    s.pairs.set(left.id, right.id);
    right.visible = false;
    right.coord = left.coord;
    return OK;
  }
  if (parts[0] === "pairs" && parts[2] === "separate") {
    for (const [l, r] of s.pairs) {
      if (l === parts[1] || r === parts[1]) {
        s.pairs.delete(l);
        const right = speaker(s, r);
        right.visible = true;
        right.coord = right.id;
        return OK;
      }
    }
    throw new MockError(502, "Geen stereopaar");
  }

  if (parts[0] === "speakers") {
    const sp = speaker(s, parts[1]);
    const action = parts[2];
    if (action === "eq" && method === "GET") return sp.eq;
    if (method !== "POST") throw new MockError(405, "Niet toegestaan");
    switch (action) {
      case "volume":
        sp.volume = num(body.volume, 0, 100);
        for (const [l, r] of s.pairs) if (l === sp.id) speaker(s, r).volume = sp.volume;
        return OK;
      case "mute":
        sp.mute = Boolean(body.mute);
        return OK;
      case "join": {
        const target = coordOf(s, String(body.targetId));
        if (target.id === sp.id) throw new MockError(400, "Een speaker kan niet bij zichzelf");
        sp.coord = target.id;
        for (const [l, r] of s.pairs) if (l === sp.id) speaker(s, r).coord = target.id;
        for (const other of s.speakers.values()) if (other.coord === sp.id && other.id !== sp.id) other.coord = target.id;
        return OK;
      }
      case "unjoin":
        sp.coord = sp.id;
        for (const [l, r] of s.pairs) if (l === sp.id) speaker(s, r).coord = sp.id;
        if (!s.playback.get(sp.id)) s.playback.set(sp.id, freshPlayback());
        return OK;
      case "eq": {
        if (body.bass != null) sp.eq.bass = num(body.bass, -10, 10);
        if (body.treble != null) sp.eq.treble = num(body.treble, -10, 10);
        if (body.loudness != null) sp.eq.loudness = Boolean(body.loudness);
        if (body.nightMode != null) throw new MockError(400, "Nachtmodus werkt alleen op soundbars");
        return sp.eq;
      }
    }
  }

  if (parts[0] === "groups") {
    const coord = coordOf(s, parts[1]);
    const p = pb(s, coord.id);
    tick(p);
    const members = [...s.speakers.values()].filter((x) => x.coord === coord.id);
    const action = parts.slice(2).join("/");
    if (method === "GET" && action === "queue") return { items: p.queue, currentIndex: p.queue.length ? p.index : null };
    switch (action) {
      case "volume": {
        const target = num(body.volume, 0, 100);
        const vis = members.filter((m) => m.visible);
        const current = vis.reduce((a, m) => a + m.volume, 0) / vis.length || 1;
        for (const m of members) m.volume = Math.max(0, Math.min(100, Math.round((m.volume * target) / current)));
        return OK;
      }
      case "mute":
        for (const m of members) m.mute = Boolean(body.mute);
        return OK;
      case "transport": {
        const a = String(body.action);
        if (a === "toggle") setPlaying(p, p.state !== "playing");
        else if (a === "play") setPlaying(p, true);
        else if (a === "pause" || a === "stop") setPlaying(p, false);
        else if (a === "next") {
          p.index = Math.min(p.index + 1, Math.max(0, p.queue.length - 1));
          p.basePos = 0;
          p.startedAt = Date.now();
        } else if (a === "previous") {
          if (position(p) > 5000) p.basePos = 0;
          else p.index = Math.max(0, p.index - 1);
          p.basePos = 0;
          p.startedAt = Date.now();
        } else throw new MockError(422, "Onbekende actie");
        return OK;
      }
      case "seek":
        p.basePos = num(body.positionMs, 0, TRACK_MS);
        p.startedAt = Date.now();
        return OK;
      case "playmode":
        if (typeof body.shuffle === "boolean") p.shuffle = body.shuffle;
        if (body.repeat === "off" || body.repeat === "all" || body.repeat === "one") p.repeat = body.repeat;
        return OK;
      case "spotify": {
        const uri = String(body.uri ?? "");
        if (!/^spotify:(track|album|playlist|episode|show):[A-Za-z0-9]+$/.test(uri)) throw new MockError(400, "Ongeldige Spotify-link");
        const item = spotifyItem(uri);
        const mode = body.mode ?? "play";
        p.radio = null;
        if (mode === "play") {
          p.queue = reindex([{ ...item, index: 0 }]);
          p.index = 0;
          p.basePos = 0;
          setPlaying(p, true);
        } else if (mode === "next") {
          p.queue.splice(p.index + 1, 0, { ...item, index: 0 });
          p.queue = reindex(p.queue);
        } else {
          p.queue = reindex([...p.queue, { ...item, index: 0 }]);
        }
        return { ok: true, uri };
      }
      case "takeover": {
        const track = String(body.trackUri ?? "");
        if (!/^spotify:(track|episode):[A-Za-z0-9]+$/.test(track)) throw new MockError(400, "Ongeldig nummer");
        const ctx = /^spotify:(album|playlist):[A-Za-z0-9]+$/.test(String(body.contextUri ?? "")) ? String(body.contextUri) : null;
        p.radio = null;
        p.queue = reindex(ctx ? [...DEMO_TRACKS.map((t) => ({ ...t, index: 0 }))] : [{ ...spotifyItem(track), index: 0 }]);
        p.index = 0;
        p.basePos = Number(body.positionMs ?? 0);
        setPlaying(p, true);
        return { ok: true, index: 0, context: ctx };
      }
      case "sleep": {
        const minutes = body.minutes == null ? 0 : num(body.minutes, 0, 180);
        p.sleepUntil = minutes ? Date.now() + minutes * 60_000 : null;
        return OK;
      }
      case "favorite": {
        const fav = FAVORITES.find((f) => f.id === String(body.favoriteId));
        if (!fav) throw new MockError(404, "Favoriet niet gevonden");
        if (fav.radio) {
          p.radio = fav.radio;
        } else {
          p.radio = null;
          p.queue = DEMO_TRACKS.map((t, index) => ({ ...t, index }));
          p.index = 0;
          p.basePos = 0;
        }
        setPlaying(p, true);
        return OK;
      }
      case "radio":
        if (!/^[sp]\d+$/.test(String(body.stationId))) throw new MockError(400, "Ongeldige TuneIn-zender");
        p.radio = String(body.title ?? "Radio");
        setPlaying(p, true);
        return OK;
      case "queue/move": {
        const from = num(body.fromIndex, 0, p.queue.length - 1);
        const to = num(body.toIndex, 0, p.queue.length - 1);
        const current = p.queue[p.index];
        const [moved] = p.queue.splice(from, 1);
        p.queue.splice(to, 0, moved);
        p.index = Math.max(0, p.queue.indexOf(current));
        p.queue = reindex(p.queue);
        return OK;
      }
      case "queue/remove": {
        const i = num(body.index, 0, p.queue.length - 1);
        p.queue.splice(i, 1);
        p.queue = reindex(p.queue);
        if (i < p.index) p.index -= 1;
        p.index = Math.min(p.index, Math.max(0, p.queue.length - 1));
        return OK;
      }
      case "queue/play":
        p.index = num(body.index, 0, p.queue.length - 1);
        p.radio = null;
        p.basePos = 0;
        setPlaying(p, true);
        return OK;
      case "queue/clear":
        p.queue = [];
        p.index = 0;
        p.state = "stopped";
        return OK;
    }
  }
  throw new MockError(404, "Onbekend pad");
}

function saveAlarm(s: Store, body: Body, id?: string): Alarm {
  const time = String(body.time ?? "");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new MockError(422, "Ongeldige tijd");
  const alarm: Alarm = {
    id: id ?? String(s.nextAlarm++),
    speakerId: String(body.speakerId),
    time,
    durationMinutes: num(body.durationMinutes ?? 60, 5, 1380),
    recurrence: (body.recurrence as Alarm["recurrence"]) ?? "DAILY",
    enabled: body.enabled !== false,
    volume: num(body.volume ?? 20, 0, 100),
    includeGrouped: Boolean(body.includeGrouped),
    sound: body.favoriteId ? "favorite" : "chime",
  };
  speaker(s, alarm.speakerId!);
  const idx = s.alarms.findIndex((a) => a.id === alarm.id);
  if (idx >= 0) s.alarms[idx] = alarm;
  else s.alarms.push(alarm);
  return alarm;
}
