"use client";

import { useEffect, useState } from "react";

import { bridgeApi } from "@/lib/client/api";
import { formatDuration, formatSleep } from "@/lib/format";
import type { RepeatMode } from "@/lib/types";

import { type NowPlaying, useApp } from "./store";
import { Ambient, Bars, Cover, Icon, IconButton, Sheet, Slider } from "./ui";

const SOURCE_LABEL: Partial<Record<string, string>> = {
  "spotify-connect": "Spotify Connect",
  radio: "Radio",
  "line-in": "Line-in",
  tv: "Tv",
  airplay: "AirPlay",
};

/** Positie die doortikt tussen twee polls door. */
export function useLivePosition(now: NowPlaying | null): number | null {
  const [tick, setTick] = useState(() => Date.now());
  const playing = now?.state === "playing";
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setTick(Date.now()), 500);
    return () => clearInterval(t);
  }, [playing]);
  if (!now || now.positionMs == null) return null;
  if (!playing) return now.positionMs;
  const pos = now.positionMs + Math.max(0, tick - now.sampledAt);
  return now.durationMs ? Math.min(pos, now.durationMs) : pos;
}

export function Progress({ compact = false }: { compact?: boolean }) {
  const { now, seek } = useApp();
  const pos = useLivePosition(now);
  const dur = now?.durationMs ?? null;
  if (!now || !now.canSeek || dur == null) {
    return compact ? null : <div className="h-11" />;
  }
  return (
    <div className="w-full">
      <Slider
        label="Positie in nummer"
        min={0}
        max={dur}
        step={1000}
        value={pos ?? 0}
        onChange={() => {}}
        onCommit={seek}
        valueText={(v) => `${formatDuration(v)} van ${formatDuration(dur)}`}
      />
      {!compact && (
        <div className="-mt-1 flex justify-between text-xs tabular-nums text-muted">
          <span>{formatDuration(pos)}</span>
          <span>{formatDuration(dur)}</span>
        </div>
      )}
    </div>
  );
}

const nextRepeat: Record<RepeatMode, RepeatMode> = { off: "all", all: "one", one: "off" };
const repeatLabel: Record<RepeatMode, string> = { off: "Herhalen uit", all: "Alles herhalen", one: "Dit nummer herhalen" };

export function Transport({ size = "lg" }: { size?: "lg" | "md" }) {
  const { now, transport, setShuffle, setRepeat } = useApp();
  const playing = now?.state === "playing" || now?.state === "loading";
  const disabled = !now;
  return (
    <div className={`flex items-center justify-center ${size === "lg" ? "gap-4" : "gap-2"}`}>
      <IconButton
        icon="shuffle"
        label={now?.shuffle ? "Shuffle uit" : "Shuffle aan"}
        active={now?.shuffle}
        disabled={disabled || now?.isRadio}
        onClick={() => setShuffle(!now?.shuffle)}
        size={20}
      />
      <IconButton icon="prev" label="Vorige" disabled={disabled || !now?.canSkip} onClick={() => transport("previous")} size={size === "lg" ? 26 : 22} />
      <IconButton
        icon={playing ? "pause" : "play"}
        label={playing ? "Pauze" : "Afspelen"}
        variant="solid"
        disabled={disabled}
        onClick={() => transport("toggle")}
        size={size === "lg" ? 28 : 24}
        className={size === "md" ? "!h-12 !w-12" : ""}
      />
      <IconButton icon="next" label="Volgende" disabled={disabled || !now?.canSkip} onClick={() => transport("next")} size={size === "lg" ? 26 : 22} />
      <span className="relative">
        <IconButton
          icon="repeat"
          label={repeatLabel[now?.repeat ?? "off"]}
          active={now?.repeat !== "off" && !!now}
          disabled={disabled || now?.isRadio}
          onClick={() => setRepeat(nextRepeat[now?.repeat ?? "off"])}
          size={20}
        />
        {now?.repeat === "one" && <span className="pointer-events-none absolute right-2 top-2 text-[9px] font-bold text-accent">1</span>}
      </span>
    </div>
  );
}

export function VolumeControl({ className = "" }: { className?: string }) {
  const { now, setVolume, setMute, targetGroup } = useApp();
  if (!now || now.volume == null) return null;
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <IconButton
        icon={now.mute ? "mute" : "volume"}
        label={now.mute ? "Geluid aan" : "Dempen"}
        onClick={() => setMute(!now.mute)}
        disabled={!targetGroup}
        size={20}
      />
      <Slider label={targetGroup ? `Volume ${targetGroup.name}` : "Volume"} value={now.volume} onChange={setVolume} valueText={(v) => `${v} procent`} />
      <span className="w-7 text-right text-xs tabular-nums text-muted">{now.volume}</span>
    </div>
  );
}

/** Knop die laat zien waar je op afspeelt; opent de kiezer. */
export function OutputButton({ className = "" }: { className?: string }) {
  const { targetLabel, target } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex min-h-11 max-w-full items-center gap-2 rounded-full px-3 text-sm font-medium text-accent hover:bg-surface ${className}`}
      >
        <Icon name={target?.kind === "spotify" ? "phone" : "speaker"} size={18} />
        <span className="truncate">{targetLabel}</span>
        <Icon name="chevronDown" size={16} />
      </button>
      <OutputPicker open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function OutputPicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { bridge, bridgeStatus, devices, loadDevices, target, setTarget } = useApp();
  useEffect(() => {
    if (open) void loadDevices();
  }, [open, loadDevices]);
  const pick = (t: Parameters<typeof setTarget>[0]) => {
    setTarget(t);
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="Afspelen op">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Sonos</p>
      {bridgeStatus === "offline" && <p className="mb-3 text-sm text-muted">De bridge thuis is offline, Sonos-kamers zijn tijdelijk niet beschikbaar.</p>}
      <ul className="mb-5 space-y-1">
        {bridge?.groups.map((g) => {
          const active = target?.kind === "sonos" && (target.groupId === g.id || g.memberIds.includes(target.groupId));
          return (
            <li key={g.id}>
              <button
                type="button"
                onClick={() => pick({ kind: "sonos", groupId: g.id })}
                className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-surface ${active ? "text-accent" : ""}`}
              >
                <Icon name={g.memberIds.length > 1 ? "group" : "speaker"} />
                <span className="flex-1 truncate font-medium">{g.name}</span>
                {g.playback.state === "playing" && <span className="text-xs text-muted">speelt</span>}
                {active && <Icon name="check" size={18} />}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Spotify Connect</p>
      <ul className="space-y-1">
        {devices.map((d) => {
          const active = target?.kind === "spotify" && target.deviceId === d.id;
          return (
            <li key={d.id}>
              <button
                type="button"
                onClick={() => pick({ kind: "spotify", deviceId: d.id })}
                className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-surface ${active ? "text-accent" : ""}`}
              >
                <Icon name={d.type === "Smartphone" ? "phone" : "laptop"} />
                <span className="flex-1 truncate font-medium">{d.name}</span>
                {d.is_active && <span className="text-xs text-muted">actief</span>}
                {active && <Icon name="check" size={18} />}
              </button>
            </li>
          );
        })}
      </ul>
      {devices.length === 0 && (
        <p className="text-sm text-muted">Geen Spotify-apparaten gevonden. Open Spotify op je telefoon of laptop en probeer opnieuw.</p>
      )}
      <p className="mt-5 text-xs text-muted">
        Sonos-speakers staan hier niet tussen: Spotify laat ze niet via de Web API besturen. Kies ze daarom bovenaan, dan speelt de bridge Spotify via de Sonos-wachtrij af.
      </p>
    </Sheet>
  );
}

/** Grote weergave: hoes, titel, voortgang, bediening. */
export function NowPlayingPanel({ onQueue }: { onQueue?: () => void }) {
  const { now, targetGroup, targetLabel, go, run, toast } = useApp();
  const sleep = formatSleep(targetGroup?.sleepTimerSeconds);
  const source = targetGroup ? SOURCE_LABEL[targetGroup.playback.source] : now ? "Spotify" : undefined;
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center">
      <div className="relative isolate w-full max-w-[min(100%,26rem)]">
        <Ambient src={now?.art} clip={false} className="inset-x-6 top-12 -bottom-2 opacity-50 dark:opacity-40" />
        <Cover src={now?.art} alt={now?.title ? `Hoes van ${now.title}` : "Geen hoes"} size="full" rounded="rounded-2xl" className="shadow-xl shadow-black/10" />
      </div>
      <div className="mt-7 w-full">
        <p className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted">
          <Bars playing={now?.state === "playing"} />
          <span className="truncate">
            {targetLabel}
            {source ? ` · ${source}` : ""}
          </span>
        </p>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-2xl font-bold tracking-tight">{now?.title ?? "Er speelt niets"}</h2>
            <p className="truncate text-muted">{now?.subtitle ?? (now ? "" : "Kies iets bij Zoeken of Bibliotheek")}</p>
          </div>
          {now?.spotifyUri?.startsWith("spotify:track:") && (
            <IconButton
              icon="link"
              label="Kopieer Spotify-link"
              onClick={() => {
                const id = now.spotifyUri!.split(":")[2];
                void navigator.clipboard?.writeText(`https://open.spotify.com/track/${id}`).then(
                  () => toast("Link gekopieerd", "info"),
                  () => toast("Kopiëren lukte niet"),
                );
              }}
              size={18}
            />
          )}
        </div>
        <div className="mt-3">
          <Progress />
        </div>
        <div className="mt-1">
          <Transport />
        </div>
        <VolumeControl className="mt-4" />
        <div className="mt-3 flex flex-wrap items-center justify-center gap-1">
          <OutputButton />
          {targetGroup && (
            <button
              type="button"
              onClick={() => go({ name: "rooms" })}
              className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm text-muted hover:bg-surface"
            >
              <Icon name="group" size={18} /> Kamers
            </button>
          )}
          {onQueue && targetGroup && (
            <button type="button" onClick={onQueue} className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm text-muted hover:bg-surface">
              <Icon name="queue" size={18} /> Wachtrij
            </button>
          )}
          {sleep && targetGroup && (
            <button
              type="button"
              onClick={() => void run(() => bridgeApi.post(`groups/${targetGroup.id}/sleep`, { minutes: null }), { success: "Slaaptimer uit" })}
              className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm text-accent hover:bg-surface"
              title="Slaaptimer uitzetten"
            >
              <Icon name="moon" size={18} /> {sleep}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Onderbalk op laptop. */
export function PlayerBar() {
  const { now, go } = useApp();
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-6 border-t border-line bg-bg px-5 py-3">
      <button type="button" onClick={() => go({ name: "home" })} className="flex min-w-0 items-center gap-3 rounded-lg text-left">
        <Cover src={now?.art} alt="" size={52} />
        <span className="min-w-0">
          <span className="block truncate font-medium">{now?.title ?? "Er speelt niets"}</span>
          <span className="block truncate text-sm text-muted">{now?.subtitle ?? ""}</span>
        </span>
      </button>
      <div className="flex w-[min(40vw,32rem)] flex-col items-center">
        <Transport size="md" />
        <Progress compact />
      </div>
      <div className="flex items-center justify-end gap-2">
        <OutputButton className="max-w-52" />
        <VolumeControl className="w-44" />
      </div>
    </div>
  );
}

/** Mini-speler op telefoon, tik om uit te klappen. */
export function MiniPlayer({ onOpen }: { onOpen: () => void }) {
  const { now, transport, targetLabel } = useApp();
  const pos = useLivePosition(now);
  const pct = now?.durationMs && pos != null ? Math.min(100, (pos / now.durationMs) * 100) : 0;
  const playing = now?.state === "playing";
  return (
    <div className="relative mx-2 mb-1 overflow-hidden rounded-2xl bg-surface shadow-sm">
      <div className="flex items-center gap-3 p-2 pr-1">
        <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label="Open speler">
          <Cover src={now?.art} alt="" size={44} />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{now?.title ?? "Er speelt niets"}</span>
            <span className="block truncate text-xs text-accent">{targetLabel}</span>
          </span>
        </button>
        <IconButton icon={playing ? "pause" : "play"} label={playing ? "Pauze" : "Afspelen"} disabled={!now} onClick={() => transport("toggle")} />
        <IconButton icon="next" label="Volgende" disabled={!now?.canSkip} onClick={() => transport("next")} />
      </div>
      <div className="absolute inset-x-3 bottom-0 h-0.5 bg-surface-2">
        <div className="h-full bg-fg/70 transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
