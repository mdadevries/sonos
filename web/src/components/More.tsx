"use client";

import { useCallback, useEffect, useState } from "react";

import { bridgeApi } from "@/lib/client/api";
import { formatRecurrence, formatSleep } from "@/lib/format";
import type { Alarm, AlarmInput, Eq, Favorite } from "@/lib/types";

import { useApp } from "./store";
import { BridgeOffline, BridgeOnly } from "./Status";
import { Button, Icon, IconButton, SectionTitle, Segmented, Sheet, Slider, Spinner, Toggle } from "./ui";

// ---------------------------------------------------------------- slaaptimer
function SleepTimer() {
  const { targetGroup, run } = useApp();
  if (!targetGroup) return <p className="text-sm text-muted">Kies eerst een Sonos-kamer.</p>;
  const left = formatSleep(targetGroup.sleepTimerSeconds);
  const set = (minutes: number | null) =>
    run(() => bridgeApi.post(`groups/${targetGroup.id}/sleep`, { minutes }), {
      success: minutes ? `${targetGroup.name} stopt over ${minutes} min` : "Slaaptimer uit",
    });
  return (
    <div className="rounded-2xl border border-line p-4">
      <p className="mb-3 text-sm">
        <span className="font-medium">{targetGroup.name}</span>{" "}
        <span className="text-muted">{left ? `stopt over ${left}` : "geen slaaptimer"}</span>
      </p>
      <div className="flex flex-wrap gap-2">
        {[15, 30, 45, 60, 90].map((m) => (
          <Button key={m} onClick={() => void set(m)}>
            {m} min
          </Button>
        ))}
        {left && (
          <Button variant="ghost" onClick={() => void set(null)}>
            Uit
          </Button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- wekkers
const DAYS = [
  { d: 1, label: "ma" },
  { d: 2, label: "di" },
  { d: 3, label: "wo" },
  { d: 4, label: "do" },
  { d: 5, label: "vr" },
  { d: 6, label: "za" },
  { d: 0, label: "zo" },
];

function recurrenceToDays(rec: string): number[] {
  if (rec === "DAILY") return [0, 1, 2, 3, 4, 5, 6];
  if (rec === "WEEKDAYS") return [1, 2, 3, 4, 5];
  if (rec === "WEEKENDS") return [0, 6];
  const m = /^ON_([0-6]+)$/.exec(rec);
  return m ? [...new Set(m[1].split("").map(Number))] : [];
}

export function daysToRecurrence(days: number[]): AlarmInput["recurrence"] {
  const set = [...new Set(days)].sort();
  const key = set.join("");
  if (key === "0123456") return "DAILY";
  if (key === "12345") return "WEEKDAYS";
  if (key === "06") return "WEEKENDS";
  if (!set.length) return "ONCE";
  return `ON_${key}`;
}

const KEEP = "__keep";

function AlarmEditor({ alarm, onClose, onSaved, favorites }: { alarm: Alarm | "new"; onClose: () => void; onSaved: () => void; favorites: Favorite[] }) {
  const { bridge, run, targetGroup } = useApp();
  const speakers = bridge?.speakers ?? [];
  const initial = alarm === "new" ? null : alarm;
  const [speakerId, setSpeakerId] = useState(initial?.speakerId ?? targetGroup?.coordinatorId ?? speakers[0]?.id ?? "");
  const [time, setTime] = useState(initial?.time ?? "07:30");
  const [days, setDays] = useState<number[]>(initial ? recurrenceToDays(initial.recurrence) : [1, 2, 3, 4, 5]);
  const [volume, setVolume] = useState(initial?.volume ?? 20);
  const [duration, setDuration] = useState(initial?.durationMinutes ?? 60);
  const [includeGrouped, setIncludeGrouped] = useState(initial?.includeGrouped ?? false);
  const [favoriteId, setFavoriteId] = useState<string>(initial?.sound === "favorite" ? KEEP : "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const body: AlarmInput = {
      speakerId,
      time,
      recurrence: daysToRecurrence(days),
      volume,
      durationMinutes: duration,
      includeGrouped,
      enabled: initial?.enabled ?? true,
      favoriteId: favoriteId && favoriteId !== KEEP ? favoriteId : null,
      keepProgram: favoriteId === KEEP,
    };
    const ok = await run(() => (initial ? bridgeApi.put(`alarms/${initial.id}`, body) : bridgeApi.post("alarms", body)), {
      refresh: false,
      success: "Wekker opgeslagen",
    });
    setSaving(false);
    if (ok) {
      onSaved();
      onClose();
    }
  };

  return (
    <Sheet open onClose={onClose} title={initial ? "Wekker aanpassen" : "Nieuwe wekker"}>
      <div className="space-y-5">
        <label className="block">
          <span className="mb-1 block text-xs text-muted">Tijd</span>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="min-h-12 w-full rounded-xl border border-line bg-bg px-3 text-2xl tabular-nums" required />
        </label>
        <fieldset>
          <legend className="mb-1 text-xs text-muted">Dagen ({formatRecurrence(daysToRecurrence(days))})</legend>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map(({ d, label }) => {
              const on = days.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setDays(on ? days.filter((x) => x !== d) : [...days, d])}
                  className={`h-11 w-11 rounded-full text-sm font-medium ${on ? "bg-fg text-bg" : "bg-surface"}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </fieldset>
        <label className="block">
          <span className="mb-1 block text-xs text-muted">Kamer</span>
          <select value={speakerId} onChange={(e) => setSpeakerId(e.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-bg px-3">
            {speakers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-muted">Geluid</span>
          <select value={favoriteId} onChange={(e) => setFavoriteId(e.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-bg px-3">
            {initial?.sound === "favorite" && <option value={KEEP}>Huidige favoriet houden</option>}
            <option value="">Sonos-geluid</option>
            {favorites.map((f) => (
              <option key={f.id} value={f.id}>
                {f.title}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-muted">Radiozenders werken het betrouwbaarst als wekgeluid.</span>
        </label>
        <div>
          <div className="flex justify-between text-xs text-muted">
            <span>Volume</span>
            <span className="tabular-nums">{volume}</span>
          </div>
          <Slider label="Wekkervolume" value={volume} onChange={setVolume} onCommit={setVolume} />
        </div>
        <label className="block">
          <span className="mb-1 block text-xs text-muted">Stopt na</span>
          <select value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="min-h-11 w-full rounded-xl border border-line bg-bg px-3">
            {[15, 30, 60, 120].map((m) => (
              <option key={m} value={m}>
                {m < 60 ? `${m} minuten` : `${m / 60} uur`}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">Ook gegroepeerde kamers</span>
          <Toggle label="Ook gegroepeerde kamers" checked={includeGrouped} onChange={setIncludeGrouped} />
        </div>
        <Button variant="primary" className="w-full" disabled={saving || !speakerId} onClick={() => void save()}>
          {saving ? <Spinner className="h-4 w-4" /> : "Opslaan"}
        </Button>
      </div>
    </Sheet>
  );
}

function Alarms() {
  const { bridge, run } = useApp();
  const [alarms, setAlarms] = useState<Alarm[] | null>(null);
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [editing, setEditing] = useState<Alarm | "new" | null>(null);
  const load = useCallback(async () => {
    try {
      const data = await bridgeApi.get<{ items: Alarm[] }>("alarms");
      setAlarms(data.items);
    } catch {
      setAlarms([]);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    void bridgeApi.get<{ items: Favorite[] }>("favorites").then((d) => setFavorites(d.items), () => {});
  }, [load]);

  const name = (id: string | null) => bridge?.speakers.find((s) => s.id === id)?.name ?? "Onbekende kamer";
  const toggle = (a: Alarm, enabled: boolean) => {
    setAlarms((cur) => cur?.map((x) => (x.id === a.id ? { ...x, enabled } : x)) ?? null);
    void run(
      () =>
        bridgeApi.put(`alarms/${a.id}`, {
          speakerId: a.speakerId,
          time: a.time,
          recurrence: a.recurrence,
          volume: a.volume,
          durationMinutes: a.durationMinutes,
          includeGrouped: a.includeGrouped,
          enabled,
          keepProgram: true,
        }),
      { refresh: false },
    ).then(load);
  };

  if (!alarms) return <Spinner />;
  return (
    <div className="rounded-2xl border border-line">
      {alarms.length === 0 && <p className="p-4 text-sm text-muted">Nog geen wekkers.</p>}
      <ul className="divide-y divide-line">
        {alarms.map((a) => (
          <li key={a.id} className="flex items-center gap-3 p-3 pl-4">
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditing(a)}>
              <span className={`block text-2xl font-semibold tabular-nums ${a.enabled ? "" : "text-muted"}`}>{a.time}</span>
              <span className="block truncate text-sm text-muted">
                {formatRecurrence(a.recurrence)} · {name(a.speakerId)} · volume {a.volume}
              </span>
            </button>
            <Toggle label={`Wekker ${a.time} ${a.enabled ? "uitzetten" : "aanzetten"}`} checked={a.enabled} onChange={(v) => toggle(a, v)} />
            <IconButton
              icon="trash"
              label={`Wekker ${a.time} verwijderen`}
              size={18}
              onClick={() => void run(() => bridgeApi.del(`alarms/${a.id}`), { refresh: false, success: "Wekker verwijderd" }).then(load)}
            />
          </li>
        ))}
      </ul>
      <div className="p-3">
        <Button icon="plus" onClick={() => setEditing("new")}>
          Wekker toevoegen
        </Button>
      </div>
      {editing && <AlarmEditor alarm={editing} favorites={favorites} onClose={() => setEditing(null)} onSaved={() => void load()} />}
    </div>
  );
}

// ---------------------------------------------------------------- EQ per speaker
function EqPanel() {
  const { bridge, run, targetGroup } = useApp();
  const speakers = bridge?.speakers ?? [];
  const [speakerId, setSpeakerId] = useState(targetGroup?.coordinatorId ?? speakers[0]?.id ?? "");
  const [eq, setEq] = useState<Eq | null>(null);

  useEffect(() => {
    if (!speakerId) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEq(null);
    bridgeApi.get<Eq>(`speakers/${speakerId}/eq`).then(
      (d) => !cancelled && setEq(d),
      () => !cancelled && setEq(null),
    );
    return () => {
      cancelled = true;
    };
  }, [speakerId]);

  const update = (patch: Partial<Eq>) => {
    setEq((cur) => (cur ? { ...cur, ...patch } : cur));
    void run(() => bridgeApi.post<Eq>(`speakers/${speakerId}/eq`, patch), { refresh: false });
  };

  return (
    <div className="rounded-2xl border border-line p-4">
      <Segmented label="Speaker" value={speakerId} onChange={setSpeakerId} options={speakers.map((s) => ({ value: s.id, label: s.name }))} />
      {!eq ? (
        <div className="py-6">
          <Spinner />
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {(["bass", "treble"] as const).map((k) => (
            <div key={k}>
              <div className="flex justify-between text-sm">
                <span>{k === "bass" ? "Bas" : "Hoog"}</span>
                <span className="tabular-nums text-muted">{eq[k] > 0 ? `+${eq[k]}` : eq[k]}</span>
              </div>
              <Slider label={k === "bass" ? "Bas" : "Hoog"} min={-10} max={10} value={eq[k]} onChange={(v) => setEq({ ...eq, [k]: v })} onCommit={(v) => update({ [k]: v })} />
            </div>
          ))}
          <div className="flex items-center justify-between">
            <span className="text-sm">Loudness</span>
            <Toggle label="Loudness" checked={eq.loudness} onChange={(v) => update({ loudness: v })} />
          </div>
          {eq.nightMode !== null && (
            <div className="flex items-center justify-between">
              <span className="text-sm">Nachtmodus</span>
              <Toggle label="Nachtmodus" checked={!!eq.nightMode} onChange={(v) => update({ nightMode: v })} />
            </div>
          )}
          {eq.dialogMode !== null && (
            <div className="flex items-center justify-between">
              <span className="text-sm">Spraak verbeteren</span>
              <Toggle label="Spraak verbeteren" checked={!!eq.dialogMode} onChange={(v) => update({ dialogMode: v })} />
            </div>
          )}
          {eq.nightMode === null && <p className="text-xs text-muted">Nachtmodus en spraakverbetering bestaan alleen op soundbars.</p>}
          <Button variant="ghost" onClick={() => update({ bass: 0, treble: 0, loudness: true })}>
            Terug naar standaard
          </Button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- uitleg S1
function S1Help() {
  return (
    <div className="space-y-3 rounded-2xl border border-line p-4 text-sm">
      <p>Deze dingen kunnen alleen in de Sonos S1-app (eenmalig, niet elke dag):</p>
      <ul className="space-y-2">
        <li className="flex gap-2">
          <Icon name="wifi" size={18} className="mt-0.5 shrink-0 text-muted" />
          <span>
            <span className="font-medium">Speakers op een nieuw wifi zetten.</span>{" "}
            <a className="text-accent underline-offset-2 hover:underline" href="https://support.sonos.com/en/article/connect-sonos-to-a-new-router-or-wi-fi-network" target="_blank" rel="noreferrer">
              Uitleg van Sonos
            </a>
          </span>
        </li>
        <li className="flex gap-2">
          <Icon name="refresh" size={18} className="mt-0.5 shrink-0 text-muted" />
          <span>
            <span className="font-medium">Firmware-updates.</span> S1-app → Instellingen → Systeem → Systeemupdates.
          </span>
        </li>
        <li className="flex gap-2">
          <Icon name="plus" size={18} className="mt-0.5 shrink-0 text-muted" />
          <span>
            <span className="font-medium">Speakers toevoegen of hernoemen, en muziekdiensten (zoals Spotify) koppelen.</span> Spotify moet één keer in de S1-app
            gekoppeld zijn, anders kan de bridge geen Spotify afspelen.
          </span>
        </li>
        <li className="flex gap-2">
          <Icon name="star" size={18} className="mt-0.5 shrink-0 text-muted" />
          <span>
            <span className="font-medium">Sonos-favorieten maken.</span> Afspelen kan hier.
          </span>
        </li>
      </ul>
      <p className="text-muted">
        <a className="text-accent underline-offset-2 hover:underline" href="https://support.sonos.com/en/article/update-to-the-latest-sonos-app-using-the-s1-controller" target="_blank" rel="noreferrer">
          Over S1 en S2
        </a>
      </p>
    </div>
  );
}

function Account() {
  const { user, run } = useApp();
  return (
    <div className="space-y-3 rounded-2xl border border-line p-4 text-sm">
      <div className="flex items-center gap-3">
        {user.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.image} alt="" className="h-10 w-10 rounded-full object-cover" />
        ) : (
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 font-semibold">{user.name.slice(0, 1).toUpperCase()}</div>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{user.name}</p>
          <p className="truncate text-xs text-muted">Spotify-ID {user.id}</p>
        </div>
        <Button
          variant="ghost"
          icon="logout"
          onClick={() =>
            void run(async () => {
              await fetch("/api/auth/logout", { method: "POST" });
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- volledige reload wist alle state
              window.location.href = "/login";
            }, { refresh: false })
          }
        >
          Uitloggen
        </Button>
      </div>

    </div>
  );
}

function Connection() {
  const { mode, bridgeStatus } = useApp();
  const [status, setStatus] = useState<{ configured: boolean; connected: boolean; bridgeConfigured: boolean } | null>(null);
  useEffect(() => {
    fetch("/api/sonos/status")
      .then((r) => (r.ok ? r.json() : null))
      .then(setStatus, () => setStatus(null));
  }, []);
  const row = (on: boolean, label: string, hint: string) => (
    <li className="flex items-start gap-3">
      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${on ? "bg-green-500" : "bg-surface-2"}`} aria-hidden="true" />
      <span>
        <span className="font-medium">{label}</span> <span className="text-muted">{hint}</span>
      </span>
    </li>
  );
  return (
    <div className="space-y-3 rounded-2xl border border-line p-4 text-sm">
      <ul className="space-y-2">
        {row(
          bridgeStatus === "online" && mode === "bridge",
          "Bridge thuis",
          bridgeStatus === "online" && mode === "bridge" ? "aan: alle functies" : status?.bridgeConfigured ? "uit (MacBook dicht of weg?)" : "niet ingesteld",
        )}
        {row(!!status?.connected, "Sonos-cloud", status?.connected ? "gekoppeld: basis werkt altijd" : status?.configured ? "nog niet gekoppeld" : "niet ingesteld")}
      </ul>
      {status?.configured && (
        <a href="/api/sonos/connect" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-surface px-4 font-medium hover:bg-surface-2">
          <Icon name="link" size={18} /> {status.connected ? "Sonos opnieuw koppelen" : "Sonos koppelen"}
        </a>
      )}
    </div>
  );
}

export function MoreView() {
  const { bridgeStatus } = useApp();
  const sonos = bridgeStatus !== "offline";
  return (
    <div className="mx-auto max-w-2xl">
      {sonos ? (
        <>
          <SectionTitle>Slaaptimer</SectionTitle>
          <BridgeOnly what="De slaaptimer">
            <SleepTimer />
          </BridgeOnly>
          <SectionTitle>Wekkers</SectionTitle>
          <BridgeOnly what="Wekkers">
            <Alarms />
          </BridgeOnly>
          <SectionTitle>Geluid per speaker</SectionTitle>
          <BridgeOnly what="Bas, hoog en loudness">
            <EqPanel />
          </BridgeOnly>
        </>
      ) : (
        <BridgeOffline />
      )}
      <SectionTitle>Verbinding met de speakers</SectionTitle>
      <Connection />
      <SectionTitle>Kan alleen in de S1-app</SectionTitle>
      <S1Help />
      <SectionTitle>Account</SectionTitle>
      <Account />
    </div>
  );
}
