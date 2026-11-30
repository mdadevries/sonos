"use client";

import { useState } from "react";

import { bridgeApi } from "@/lib/client/api";
import type { Group, Speaker } from "@/lib/types";

import { PinnedRow } from "./Rows";
import { useApp } from "./store";
import { BridgeOffline, BridgeOnly, ModeNote } from "./Status";
import { Bars, Button, Cover, Icon, IconButton, SectionTitle, Slider, Spinner } from "./ui";

/** Laat "S1"/"S2" zien als er meer dan één Sonos-systeem in huis is. */
function useSystemLabel() {
  const { bridge } = useApp();
  const speakers = bridge?.speakers ?? [];
  const multiple = new Set(speakers.map((s) => s.household ?? "")).size > 1;
  return (groupId: string) => {
    if (!multiple) return null;
    const sp = speakers.find((s) => s.id === groupId);
    return sp?.system ?? null;
  };
}

function SystemPill({ system }: { system: string | null }) {
  if (!system) return null;
  return <span className="ml-2 rounded-full bg-surface-2 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-muted">{system}</span>;
}

function useBusy() {
  const [busy, setBusy] = useState<string | null>(null);
  const { run } = useApp();
  const act = async (key: string, fn: () => Promise<unknown>, success?: string) => {
    setBusy(key);
    await run(fn, { success });
    setTimeout(() => setBusy(null), 400);
  };
  return { busy, act };
}

function SpeakerRow({ speaker, canLeave, busy, onLeave, solo }: { speaker: Speaker; canLeave: boolean; busy: boolean; onLeave: () => void; solo: boolean }) {
  const { ov, setSpeakerVolume, setSpeakerMute } = useApp();
  const volume = ov(`spk:${speaker.id}:volume`, speaker.volume);
  const mute = ov(`spk:${speaker.id}:mute`, speaker.mute);
  return (
    <li className="flex items-center gap-2">
      <IconButton icon={mute ? "mute" : "volume"} label={mute ? `${speaker.name} geluid aan` : `${speaker.name} dempen`} onClick={() => setSpeakerMute(speaker.id, !mute)} size={18} active={mute} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className={`truncate text-sm ${solo ? "text-muted" : "font-medium"}`}>
            {solo ? "Volume" : speaker.name}
            {speaker.pair && <span className="ml-1 text-xs font-normal text-muted">stereopaar</span>}
          </span>
          <span className="text-xs tabular-nums text-muted">{volume}</span>
        </div>
        <Slider label={`Volume ${speaker.name}`} value={volume} onChange={(v) => setSpeakerVolume(speaker.id, v)} valueText={(v) => `${v} procent`} />
      </div>
      {canLeave && (
        <button type="button" onClick={onLeave} disabled={busy} className="min-h-11 rounded-full px-3 text-xs font-medium text-muted hover:bg-surface disabled:opacity-40">
          {busy ? <Spinner className="h-4 w-4" /> : "Los"}
        </button>
      )}
    </li>
  );
}

function GroupCard({ group, speakers, others }: { group: Group; speakers: Speaker[]; others: Speaker[] }) {
  const { target, setTarget, ov, setGroupVolume, setMute, targetGroup, go } = useApp();
  const { busy, act } = useBusy();
  const active = targetGroup?.id === group.id || (target?.kind === "sonos" && group.memberIds.includes(target.groupId));
  const members = speakers.filter((s) => s.groupId === group.id);
  const volume = ov(`grp:${group.id}:volume`, group.volume);
  const mute = ov(`grp:${group.id}:mute`, group.mute);
  const t = group.playback.track;
  const playing = group.playback.state === "playing";
  const systemOf = useSystemLabel();

  return (
    <section className={`min-w-0 rounded-2xl border p-4 transition ${active ? "border-accent" : "border-line"}`} aria-label={`Kamer ${group.name}`}>
      <button
        type="button"
        onClick={() => {
          setTarget({ kind: "sonos", groupId: group.id });
          go({ name: "home" });
        }}
        className="flex w-full items-center gap-3 text-left"
      >
        <Cover src={t?.art} alt="" size={52} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 truncate font-semibold">
            {playing && <Bars playing />}
            {group.name}
            <SystemPill system={systemOf(group.coordinatorId)} />
          </span>
          <span className="block truncate text-sm text-muted">
            {t ? `${playing ? "" : "Gepauzeerd · "}${t.title}${t.artist ? ` · ${t.artist}` : ""}` : "Er speelt niets"}
          </span>
        </span>
        {active && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">Gekozen</span>}
      </button>

      {members.length > 1 && (
        <div className="mt-3 flex items-center gap-2">
          <IconButton icon={mute ? "mute" : "volume"} label={mute ? "Groep geluid aan" : "Groep dempen"} size={18} onClick={() => {
            if (active) setMute(!mute);
            else void act("mute", () => bridgeApi.post(`groups/${group.id}/mute`, { mute: !mute }));
          }} />
          <div className="flex-1">
            <div className="flex justify-between text-xs text-muted">
              <span>Groepsvolume</span>
              <span className="tabular-nums">{volume}</span>
            </div>
            <Slider label={`Groepsvolume ${group.name}`} value={volume} onChange={(v) => setGroupVolume(group.id, v)} />
          </div>
        </div>
      )}

      <ul className="mt-2 space-y-1">
        {members.map((s) => (
          <SpeakerRow
            key={s.id}
            speaker={s}
            canLeave={members.length > 1}
            solo={members.length === 1}
            busy={busy === `leave:${s.id}`}
            onLeave={() => act(`leave:${s.id}`, () => bridgeApi.post(`speakers/${s.id}/unjoin`))}
          />
        ))}
      </ul>

      {others.length > 0 && (
        <div className="mt-3">
          <p className="mb-1.5 text-xs text-muted">Samen laten spelen met</p>
          <div className="flex flex-wrap gap-1.5">
            {others.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={busy === `join:${s.id}`}
                onClick={() => act(`join:${s.id}`, () => bridgeApi.post(`speakers/${s.id}/join`, { targetId: group.id }))}
                className="inline-flex min-h-9 items-center gap-1 rounded-full border border-line px-3 text-sm text-muted hover:bg-surface hover:text-fg disabled:opacity-50"
              >
                {busy === `join:${s.id}` ? <Spinner className="h-4 w-4" /> : <Icon name="plus" size={14} />}
                {s.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function PairSection() {
  const { bridge } = useApp();
  const { busy, act } = useBusy();
  const speakers = bridge?.speakers ?? [];
  const pairs = speakers.filter((s) => s.pair?.role === "L");
  const free = speakers.filter((s) => !s.pair);
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const name = (id: string) => speakers.find((s) => s.id === id)?.name ?? "andere speaker";

  return (
    <>
      <SectionTitle>Stereopaar</SectionTitle>
      <div className="rounded-2xl border border-line p-4">
        {pairs.length > 0 && (
          <ul className="mb-4 space-y-2">
            {pairs.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2">
                <span className="text-sm">
                  <span className="font-medium">{s.name}</span> <span className="text-muted">(links + rechts)</span>
                </span>
                <Button variant="ghost" icon="unlink" disabled={busy === s.id} onClick={() => act(s.id, () => bridgeApi.post(`pairs/${s.id}/separate`), "Stereopaar opgeheven")}>
                  Opheffen
                </Button>
              </li>
            ))}
          </ul>
        )}
        {free.length >= 2 ? (
          <form
            className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              if (left && right && left !== right) void act("pair", () => bridgeApi.post("pairs", { leftId: left, rightId: right }), `Stereopaar gemaakt: ${name(left)} + ${name(right)}`);
            }}
          >
            <label className="text-sm">
              <span className="mb-1 block text-xs text-muted">Links</span>
              <select value={left} onChange={(e) => setLeft(e.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-bg px-3">
                <option value="">Kies…</option>
                {free.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-muted">Rechts</span>
              <select value={right} onChange={(e) => setRight(e.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-bg px-3">
                <option value="">Kies…</option>
                {free
                  .filter((s) => s.id !== left)
                  .filter((s) => !left || (s.household ?? null) === (speakers.find((x) => x.id === left)?.household ?? null))
                  .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" variant="primary" icon="link" disabled={!left || !right || busy === "pair"} className="self-end">
              Koppelen
            </Button>
          </form>
        ) : (
          pairs.length === 0 && <p className="text-sm text-muted">Je hebt minstens twee losse speakers nodig.</p>
        )}
        <p className="mt-3 text-xs text-muted">Werkt het best met twee speakers van hetzelfde model in dezelfde ruimte.</p>
      </div>
    </>
  );
}

export function RoomsView() {
  const { bridge, bridgeStatus, mode, targetGroup } = useApp();
  const { busy, act } = useBusy();
  if (bridgeStatus === "offline") return <BridgeOffline />;
  if (!bridge) return <div className="flex justify-center py-16"><Spinner /></div>;
  const groups = bridge.groups;
  return (
    <div>
      <ModeNote />
      <PinnedRow title="Snel afspelen" />
      <div className="mb-4 flex flex-wrap gap-2">
        <Button icon="group" disabled={groups.length <= 1 || busy === "all"} onClick={() =>
            act("all", () => bridgeApi.post("groups/all", targetGroup ? { coordinatorId: targetGroup.id } : {}), "Alles speelt samen")
          }>
          Alles samen
        </Button>
        <Button icon="unlink" disabled={groups.length === bridge.speakers.length || busy === "none"} onClick={() => act("none", () => bridgeApi.post("groups/none"), "Alle kamers los")}>
          Alles los
        </Button>
        <Button variant="ghost" icon="refresh" disabled={busy === "scan" || mode === "cloud"} onClick={() => act("scan", () => bridgeApi.post("rediscover"), "Speakers opnieuw gezocht")}>
          Opnieuw zoeken
        </Button>
      </div>
      {bridge.speakers.length === 0 && (
        <p className="rounded-2xl bg-surface p-4 text-sm">
          De bridge draait, maar vindt geen speakers. Staan ze aan en op hetzelfde wifi als de bridge? Zet anders hun IP&apos;s in <code>SONOS_IPS</code>.
        </p>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        {groups.map((g) => (
          <GroupCard
            key={g.id}
            group={g}
            speakers={bridge.speakers}
            others={bridge.speakers.filter((s) => {
              const coord = bridge.speakers.find((x) => x.id === g.coordinatorId);
              return s.groupId !== g.id && (s.household ?? null) === (coord?.household ?? null);
            })}
          />
        ))}
      </div>
      {mode === "bridge" ? (
        <PairSection />
      ) : (
        <>
          <SectionTitle>Stereopaar</SectionTitle>
          <BridgeOnly what="Een stereopaar maken of opheffen">{null}</BridgeOnly>
        </>
      )}
    </div>
  );
}

/** Compacte kamerlijst voor de zijbalk op laptop. */
export function RoomSidebar() {
  const { bridge, bridgeStatus, target, setTarget, targetGroup, ov, setGroupVolume } = useApp();
  const systemOf = useSystemLabel();
  if (bridgeStatus === "offline") {
    return <p className="px-3 text-sm text-muted">Bridge offline: alleen Spotify werkt nu.</p>;
  }
  if (!bridge) return <div className="px-3"><Spinner /></div>;
  return (
    <ul className="space-y-1">
      {bridge.groups.map((g) => {
        const active = targetGroup?.id === g.id || (target?.kind === "sonos" && g.memberIds.includes(target.groupId));
        const vol = ov(`grp:${g.id}:volume`, g.volume);
        return (
          <li key={g.id} className={`rounded-xl px-3 py-2 ${active ? "bg-surface" : "hover:bg-surface"}`}>
            <button type="button" onClick={() => setTarget({ kind: "sonos", groupId: g.id })} className="flex w-full items-center gap-2 text-left">
              <Bars playing={g.playback.state === "playing"} className="shrink-0" />
              <span className={`min-w-0 flex-1 truncate text-sm font-medium ${active ? "text-accent" : ""}`}>
                {g.name}
                <SystemPill system={systemOf(g.coordinatorId)} />
              </span>
            </button>
            <p className="truncate pl-4 text-xs text-muted">{g.playback.track?.title ?? "Stil"}</p>
            <div className="pl-3">
              <Slider label={`Volume ${g.name}`} value={vol} onChange={(v) => setGroupVolume(g.id, v)} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
