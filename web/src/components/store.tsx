"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { ApiFail, bridgeApi, spotifyApi } from "@/lib/client/api";
import { type Overrides, prune, resolve, setOverride } from "@/lib/optimistic";
import type {
  BridgeState,
  Group,
  RepeatMode,
  SessionUser,
  SpotifyDevice,
  SpotifyPlayback,
} from "@/lib/types";

export type Target = { kind: "sonos"; groupId: string } | { kind: "spotify"; deviceId: string | null };

export type View =
  | { name: "home" }
  | { name: "search" }
  | { name: "library" }
  | { name: "rooms" }
  | { name: "queue" }
  | { name: "more" }
  | { name: "detail"; kind: "album" | "playlist" | "artist"; id: string; title: string; uri: string };

export type PlayMode = "play" | "queue" | "next";
export type PlayRequest = {
  uri: string; // track/album/playlist
  mode?: PlayMode;
  contextUri?: string; // album/playlist waar het nummer in zit
  offsetIndex?: number; // positie van het nummer in die context
};

export type BridgeStatus = "unknown" | "online" | "offline";

type Toast = { id: number; message: string; kind: "error" | "info" };

/** Eén uniforme "nu spelend"-weergave voor Sonos en Spotify Connect. */
export type NowPlaying = {
  title: string | null;
  subtitle: string | null;
  art: string | null;
  state: "playing" | "paused" | "stopped" | "loading";
  positionMs: number | null;
  durationMs: number | null;
  sampledAt: number;
  shuffle: boolean;
  repeat: RepeatMode;
  canSeek: boolean;
  canSkip: boolean;
  volume: number | null;
  mute: boolean;
  spotifyUri: string | null;
  isRadio: boolean;
};

type Ctx = {
  user: SessionUser;
  view: View;
  go: (v: View) => void;
  back: () => void;
  canGoBack: boolean;
  bridge: BridgeState | null;
  bridgeStatus: BridgeStatus;
  bridgeMessage: string | null;
  /** "bridge" = alles kan, "cloud" = via Sonos-cloud (basis) */
  mode: "bridge" | "cloud";
  refreshBridge: () => Promise<void>;
  playback: SpotifyPlayback;
  devices: SpotifyDevice[];
  loadDevices: () => Promise<void>;
  target: Target | null;
  setTarget: (t: Target) => void;
  targetGroup: Group | null;
  targetLabel: string;
  now: NowPlaying | null;
  ov: <T>(key: string, server: T) => T;
  optimistic: (key: string, value: unknown) => void;
  toast: (message: string, kind?: Toast["kind"]) => void;
  toasts: Toast[];
  dismissToast: (id: number) => void;
  run: (fn: () => Promise<unknown>, opts?: { refresh?: boolean; success?: string }) => Promise<boolean>;
  // acties
  transport: (action: "toggle" | "next" | "previous") => void;
  seek: (ms: number) => void;
  setShuffle: (v: boolean) => void;
  setRepeat: (v: RepeatMode) => void;
  setVolume: (v: number) => void;
  setMute: (v: boolean) => void;
  setSpeakerVolume: (id: string, v: number) => void;
  setSpeakerMute: (id: string, v: boolean) => void;
  setGroupVolume: (groupId: string, v: number) => void;
  play: (req: PlayRequest) => Promise<void>;
};

const AppContext = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp buiten AppProvider");
  return ctx;
}

const TARGET_KEY = "sonos.target";
const BRIDGE_POLL_MS = 2500;
const CLOUD_POLL_MS = 4000;
const BRIDGE_OFFLINE_POLL_MS = 15000;
const SPOTIFY_POLL_MS = 3000;

function useVisible(): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

function confirmedValues(state: BridgeState): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const s of state.speakers) {
    out[`spk:${s.id}:volume`] = s.volume;
    out[`spk:${s.id}:mute`] = s.mute;
  }
  for (const g of state.groups) {
    out[`grp:${g.id}:volume`] = g.volume;
    out[`grp:${g.id}:mute`] = g.mute;
    out[`grp:${g.id}:state`] = g.playback.state;
    out[`grp:${g.id}:shuffle`] = g.playback.shuffle;
    out[`grp:${g.id}:repeat`] = g.playback.repeat;
  }
  return out;
}

const repeatToSpotify: Record<RepeatMode, string> = { off: "off", all: "context", one: "track" };
const repeatFromSpotify: Record<string, RepeatMode> = { off: "off", context: "all", track: "one" };

export function AppProvider({ user, children }: { user: SessionUser; children: ReactNode }) {
  const visible = useVisible();
  const [history, setHistory] = useState<View[]>([{ name: "home" }]);
  const view = history[history.length - 1];
  const [bridge, setBridge] = useState<BridgeState | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus>("unknown");
  const [bridgeMessage, setBridgeMessage] = useState<string | null>(null);
  const [playback, setPlayback] = useState<SpotifyPlayback>(null);
  const [playbackAt, setPlaybackAt] = useState(0);
  const [devices, setDevices] = useState<SpotifyDevice[]>([]);
  const [overrides, setOverrides] = useState<Overrides>({});
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [stateAt, setStateAt] = useState(0);
  const toastId = useRef(0);

  // ---------------------------------------------------------------- navigatie
  const go = useCallback((v: View) => {
    setHistory((h) => (v.name === "detail" ? [...h, v] : [v]));
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  }, []);
  const back = useCallback(() => setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h)), []);

  // ---------------------------------------------------------------- toasts
  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback(
    (message: string, kind: Toast["kind"] = "error") => {
      const id = ++toastId.current;
      setToasts((t) => [...t.filter((x) => x.message !== message).slice(-2), { id, message, kind }]);
      setTimeout(() => dismissToast(id), kind === "error" ? 6000 : 3000);
    },
    [dismissToast],
  );

  // ---------------------------------------------------------------- bridge polling
  const refreshBridge = useCallback(async () => {
    try {
      const state = await bridgeApi.get<BridgeState>("state");
      setBridge(state);
      setStateAt(Date.now());
      setBridgeStatus("online");
      setBridgeMessage(null);
      setOverrides((o) => prune(o, confirmedValues(state)));
    } catch (e) {
      if (e instanceof ApiFail && e.status === 429) return; // even wachten, status blijft
      setBridgeStatus("offline");
      // technische details (bv. "Tunnel gaf HTTP 502") helpen bij debuggen
      setBridgeMessage(e instanceof ApiFail ? (e.detail ?? null) : e instanceof Error ? e.message : String(e));
    }
  }, []);

  const mode = bridge?.mode ?? "bridge";
  const bridgeStatusRef = useRef<BridgeStatus>("unknown");
  const modeRef = useRef(mode);
  useEffect(() => {
    bridgeStatusRef.current = bridgeStatus;
    modeRef.current = mode;
  }, [bridgeStatus, mode]);

  useEffect(() => {
    if (!visible) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await refreshBridge();
      if (stop) return;
      timer = setTimeout(
        loop,
        bridgeStatusRef.current === "offline" ? BRIDGE_OFFLINE_POLL_MS : modeRef.current === "cloud" ? CLOUD_POLL_MS : BRIDGE_POLL_MS,
      );
    };
    timer = setTimeout(loop, 0);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [visible, refreshBridge]);

  // ---------------------------------------------------------------- Spotify polling
  const loadPlayback = useCallback(async () => {
    try {
      const data = await spotifyApi.get<SpotifyPlayback | { ok: true }>("me/player?additional_types=episode");
      setPlayback(data && "device" in data ? data : null);
      setPlaybackAt(Date.now());
    } catch {
      /* stil: Spotify kan even haperen */
    }
  }, []);

  const loadDevices = useCallback(async () => {
    try {
      const data = await spotifyApi.get<{ devices: SpotifyDevice[] }>("me/player/devices");
      setDevices((data.devices ?? []).filter((d) => !d.is_restricted && d.id));
    } catch {
      /* stil */
    }
  }, []);

  // ---------------------------------------------------------------- doel kiezen
  // `chosen` is wat de gebruiker koos (bewaard per apparaat); `target` is wat we echt gebruiken.
  const [chosen, setChosen] = useState<Target | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return JSON.parse(localStorage.getItem(TARGET_KEY) ?? "null");
    } catch {
      return null;
    }
  });

  const setTarget = useCallback((t: Target) => {
    setChosen(t);
    try {
      localStorage.setItem(TARGET_KEY, JSON.stringify(t));
    } catch {
      /* privémodus */
    }
  }, []);

  const target: Target | null = useMemo(() => {
    const spotifyFallback: Target = chosen?.kind === "spotify" ? chosen : { kind: "spotify", deviceId: null };
    // Bridge weg: Spotify blijft werken.
    if (bridgeStatus === "offline") return spotifyFallback;
    if (chosen?.kind === "spotify") return chosen;
    if (!bridge) return chosen;
    if (chosen?.kind === "sonos" && bridge.groups.some((g) => g.memberIds.includes(chosen.groupId))) return chosen;
    const g = bridge.groups.find((x) => x.playback.state === "playing") ?? bridge.groups[0];
    return g ? { kind: "sonos", groupId: g.id } : spotifyFallback;
  }, [chosen, bridge, bridgeStatus]);

  const targetGroup = useMemo(() => {
    if (target?.kind !== "sonos" || !bridge) return null;
    const groupId = target.groupId;
    return bridge.groups.find((g) => g.id === groupId || g.memberIds.includes(groupId)) ?? null;
  }, [target, bridge]);

  const wantSpotify = chosen?.kind === "spotify" || bridgeStatus !== "online";
  useEffect(() => {
    if (!visible || !wantSpotify) return;
    const first = setTimeout(loadPlayback, 0);
    const t = setInterval(loadPlayback, SPOTIFY_POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [visible, wantSpotify, loadPlayback]);

  useEffect(() => {
    if (!visible) return;
    const first = setTimeout(loadDevices, 0);
    const t = setInterval(loadDevices, 30000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [visible, loadDevices]);

  // ---------------------------------------------------------------- optimistic
  const ov = useCallback(<T,>(key: string, server: T) => resolve(overrides, key, server), [overrides]);
  const optimistic = useCallback((key: string, value: unknown) => setOverrides((o) => setOverride(o, key, value)), []);

  const run = useCallback(
    async (fn: () => Promise<unknown>, opts: { refresh?: boolean; success?: string } = {}) => {
      try {
        await fn();
        if (opts.success) toast(opts.success, "info");
        if (opts.refresh !== false) setTimeout(() => void refreshBridge(), 350);
        return true;
      } catch (e) {
        toast(e instanceof Error ? e.message : "Er ging iets mis.");
        setOverrides({});
        return false;
      }
    },
    [toast, refreshBridge],
  );

  // ---------------------------------------------------------------- nu spelend
  const spotifyDeviceName = playback?.device?.name ?? null;
  const targetLabel =
    targetGroup?.name ??
    (target?.kind === "spotify"
      ? (devices.find((d) => d.id === target.deviceId)?.name ?? spotifyDeviceName ?? "Spotify")
      : "Kies een kamer");

  const now: NowPlaying | null = useMemo(() => {
    if (targetGroup) {
      const pbk = targetGroup.playback;
      const t = pbk.track;
      const isRadio = pbk.source === "radio";
      return {
        title: t?.title ?? null,
        subtitle: isRadio ? (t?.artist ?? "Radio") : ([t?.artist, t?.album].filter(Boolean).join(" · ") || null),
        art: t?.art ?? null,
        state: resolve(overrides, `grp:${targetGroup.id}:state`, pbk.state),
        positionMs: t?.positionMs ?? null,
        durationMs: t?.durationMs ?? null,
        sampledAt: stateAt,
        shuffle: resolve(overrides, `grp:${targetGroup.id}:shuffle`, pbk.shuffle),
        repeat: resolve(overrides, `grp:${targetGroup.id}:repeat`, pbk.repeat),
        canSeek: !isRadio && !!t?.durationMs,
        canSkip: !isRadio,
        volume: resolve(overrides, `grp:${targetGroup.id}:volume`, targetGroup.volume),
        mute: resolve(overrides, `grp:${targetGroup.id}:mute`, targetGroup.mute),
        spotifyUri: t?.spotifyUri ?? null,
        isRadio,
      };
    }
    if (target?.kind === "spotify" && playback) {
      const item = playback.item;
      const vol = playback.device?.volume_percent ?? null;
      return {
        title: item?.name ?? null,
        subtitle: item ? [item.artists?.map((a) => a.name).join(", "), item.album?.name].filter(Boolean).join(" · ") : null,
        art: item?.album?.images?.[0]?.url ?? null,
        state: resolve(overrides, "spot:state", playback.is_playing ? "playing" : "paused"),
        positionMs: playback.progress_ms,
        durationMs: item?.duration_ms ?? null,
        sampledAt: playbackAt,
        shuffle: resolve(overrides, "spot:shuffle", playback.shuffle_state),
        repeat: resolve(overrides, "spot:repeat", repeatFromSpotify[playback.repeat_state] ?? "off"),
        canSeek: !!item,
        canSkip: true,
        volume: resolve(overrides, "spot:volume", vol),
        mute: false,
        spotifyUri: item?.uri ?? null,
        isRadio: false,
      };
    }
    return null;
  }, [targetGroup, target, playback, overrides, stateAt, playbackAt]);

  // ---------------------------------------------------------------- acties
  const spotifyDeviceQuery = () => {
    const id = target?.kind === "spotify" ? target.deviceId : null;
    return id ? `?device_id=${encodeURIComponent(id)}` : "";
  };

  const afterSpotify = () => setTimeout(() => void loadPlayback(), 400);

  const transport = useCallback(
    (action: "toggle" | "next" | "previous") => {
      if (targetGroup) {
        if (action === "toggle") {
          optimistic(`grp:${targetGroup.id}:state`, now?.state === "playing" ? "paused" : "playing");
        }
        void run(() => bridgeApi.post(`groups/${targetGroup.id}/transport`, { action }));
        return;
      }
      if (action === "toggle") {
        const playing = now?.state === "playing";
        optimistic("spot:state", playing ? "paused" : "playing");
        void run(() => spotifyApi.put(`me/player/${playing ? "pause" : "play"}${spotifyDeviceQuery()}`), { refresh: false }).then(
          afterSpotify,
        );
      } else {
        void run(() => spotifyApi.post(`me/player/${action}${spotifyDeviceQuery()}`), { refresh: false }).then(afterSpotify);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [targetGroup, now?.state, run, optimistic],
  );

  const seek = useCallback(
    (ms: number) => {
      const pos = Math.max(0, Math.round(ms));
      if (targetGroup) void run(() => bridgeApi.post(`groups/${targetGroup.id}/seek`, { positionMs: pos }));
      else void run(() => spotifyApi.put(`me/player/seek?position_ms=${pos}`), { refresh: false }).then(afterSpotify);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [targetGroup, run],
  );

  const setShuffle = useCallback(
    (v: boolean) => {
      if (targetGroup) {
        optimistic(`grp:${targetGroup.id}:shuffle`, v);
        void run(() => bridgeApi.post(`groups/${targetGroup.id}/playmode`, { shuffle: v }));
      } else {
        optimistic("spot:shuffle", v);
        void run(() => spotifyApi.put(`me/player/shuffle?state=${v}`), { refresh: false }).then(afterSpotify);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [targetGroup, run, optimistic],
  );

  const setRepeat = useCallback(
    (v: RepeatMode) => {
      if (targetGroup) {
        optimistic(`grp:${targetGroup.id}:repeat`, v);
        void run(() => bridgeApi.post(`groups/${targetGroup.id}/playmode`, { repeat: v }));
      } else {
        optimistic("spot:repeat", v);
        void run(() => spotifyApi.put(`me/player/repeat?state=${repeatToSpotify[v]}`), { refresh: false }).then(afterSpotify);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [targetGroup, run, optimistic],
  );

  const setGroupVolume = useCallback(
    (groupId: string, v: number) => {
      optimistic(`grp:${groupId}:volume`, v);
      void run(() => bridgeApi.post(`groups/${groupId}/volume`, { volume: v }), { refresh: false });
    },
    [run, optimistic],
  );

  const setVolume = useCallback(
    (v: number) => {
      if (targetGroup) return setGroupVolume(targetGroup.id, v);
      optimistic("spot:volume", v);
      void run(() => spotifyApi.put(`me/player/volume?volume_percent=${v}`), { refresh: false });
    },
    [targetGroup, run, optimistic, setGroupVolume],
  );

  const setMute = useCallback(
    (v: boolean) => {
      if (!targetGroup) return;
      optimistic(`grp:${targetGroup.id}:mute`, v);
      void run(() => bridgeApi.post(`groups/${targetGroup.id}/mute`, { mute: v }));
    },
    [targetGroup, run, optimistic],
  );

  const setSpeakerVolume = useCallback(
    (id: string, v: number) => {
      optimistic(`spk:${id}:volume`, v);
      void run(() => bridgeApi.post(`speakers/${id}/volume`, { volume: v }), { refresh: false });
    },
    [run, optimistic],
  );

  const setSpeakerMute = useCallback(
    (id: string, v: boolean) => {
      optimistic(`spk:${id}:mute`, v);
      void run(() => bridgeApi.post(`speakers/${id}/mute`, { mute: v }));
    },
    [run, optimistic],
  );

  const play = useCallback(
    async (req: PlayRequest) => {
      const how = req.mode ?? "play";
      const label = how === "play" ? undefined : how === "next" ? "Speelt hierna" : "Toegevoegd aan wachtrij";
      if (targetGroup && mode === "cloud") {
        toast(
          "Spotify op Sonos kan alleen als de bridge (je MacBook) aan staat. Wel kan: een Sonos-favoriet kiezen in Bibliotheek, of in de Spotify-app zelf de kamer kiezen.",
        );
        return;
      }
      if (targetGroup) {
        const gid = targetGroup.id;
        if (how === "play" && req.contextUri && req.offsetIndex != null) {
          await run(async () => {
            await bridgeApi.post(`groups/${gid}/spotify`, { uri: req.contextUri, mode: "play" });
            if (req.offsetIndex) await bridgeApi.post(`groups/${gid}/queue/play`, { index: req.offsetIndex });
          });
        } else {
          await run(() => bridgeApi.post(`groups/${gid}/spotify`, { uri: req.uri, mode: how }), { success: label });
        }
        return;
      }
      // Spotify Connect (telefoon, laptop, webplayer)
      const q = spotifyDeviceQuery();
      if (how !== "play") {
        if (!req.uri.startsWith("spotify:track:") && !req.uri.startsWith("spotify:episode:")) {
          toast("Via Spotify kun je alleen losse nummers aan de wachtrij toevoegen. Kies een Sonos-kamer voor albums en playlists.");
          return;
        }
        await run(() => spotifyApi.post(`me/player/queue?uri=${encodeURIComponent(req.uri)}${q.replace("?", "&")}`), {
          refresh: false,
          success: "Toegevoegd aan Spotify-wachtrij",
        });
        return;
      }
      const body = req.contextUri
        ? { context_uri: req.contextUri, offset: { position: req.offsetIndex ?? 0 } }
        : req.uri.startsWith("spotify:track:") || req.uri.startsWith("spotify:episode:")
          ? { uris: [req.uri] }
          : { context_uri: req.uri };
      await run(() => spotifyApi.put(`me/player/play${q}`, body), { refresh: false });
      afterSpotify();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [targetGroup, run, toast, mode],
  );

  const value: Ctx = {
    user,
    view,
    go,
    back,
    canGoBack: history.length > 1,
    bridge,
    bridgeStatus,
    bridgeMessage,
    mode,
    refreshBridge,
    playback,
    devices,
    loadDevices,
    target,
    setTarget,
    targetGroup,
    targetLabel,
    now,
    ov,
    optimistic,
    toast,
    toasts,
    dismissToast,
    run,
    transport,
    seek,
    setShuffle,
    setRepeat,
    setVolume,
    setMute,
    setSpeakerVolume,
    setSpeakerMute,
    setGroupVolume,
    play,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
