"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { bridgeApi, spotifyApi } from "@/lib/client/api";
import { artistNames, pickImage } from "@/lib/format";
import type { QueueItem, SonosQueue, SpotifyPlayback, SpotifyTrack } from "@/lib/types";

import { BridgeOnly } from "./Status";
import { useApp } from "./store";
import { Button, Cover, Empty, Icon, IconButton, Spinner } from "./ui";

function SonosQueueList({ groupId }: { groupId: string }) {
  const { run, targetGroup } = useApp();
  const [queue, setQueue] = useState<SonosQueue | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    try {
      setQueue(await bridgeApi.get<SonosQueue>(`groups/${groupId}/queue`));
    } catch {
      /* fout komt via toast bij acties */
    }
  }, [groupId]);

  // laden bij openen, elke 5 s, en meteen als er een ander nummer gaat spelen
  const pos = targetGroup?.playback.queuePosition;
  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(load, 5000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load, pos]);

  const mutate = (next: QueueItem[], fn: () => Promise<unknown>) => {
    busy.current = true;
    setQueue((q) => (q ? { ...q, items: next.map((x, index) => ({ ...x, index })) } : q));
    void run(fn, { refresh: false }).then(() => {
      busy.current = false;
      void load();
    });
  };

  const move = (from: number, to: number) => {
    if (!queue || from === to || to < 0 || to >= queue.items.length) return;
    const items = [...queue.items];
    const [m] = items.splice(from, 1);
    items.splice(to, 0, m);
    mutate(items, () => bridgeApi.post(`groups/${groupId}/queue/move`, { fromIndex: from, toIndex: to }));
  };

  const remove = (index: number) => {
    if (!queue) return;
    mutate(
      queue.items.filter((_, i) => i !== index),
      () => bridgeApi.post(`groups/${groupId}/queue/remove`, { index }),
    );
  };

  if (!queue) return <div className="flex justify-center py-16"><Spinner /></div>;
  if (!queue.items.length) {
    return (
      <Empty icon="queue" title="De wachtrij is leeg">
        {targetGroup?.playback.source === "spotify-connect"
          ? "Deze kamer speelt nu via Spotify Connect (vanuit de Spotify-app). Die wachtrij beheert Spotify zelf. Speel iets af via deze app om de Sonos-wachtrij te gebruiken."
          : targetGroup?.playback.source === "radio"
            ? "Er speelt radio, die heeft geen wachtrij."
            : "Zoek iets en kies ‘In wachtrij’."}
      </Empty>
    );
  }
  const current = queue.currentIndex;
  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm text-muted">{queue.items.length} nummers</p>
        <Button variant="ghost" icon="trash" onClick={() => mutate([], () => bridgeApi.post(`groups/${groupId}/queue/clear`))}>
          Leegmaken
        </Button>
      </div>
      <ol>
        {queue.items.map((item, i) => (
          <li
            key={`${i}-${item.title}`}
            draggable
            onDragStart={(e) => {
              setDragFrom(i);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(i);
            }}
            onDragEnd={() => {
              setDragFrom(null);
              setDragOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragFrom != null) move(dragFrom, i);
              setDragFrom(null);
              setDragOver(null);
            }}
            className={`flex items-center gap-2 rounded-xl px-1 py-1 ${i === current ? "bg-surface" : "hover:bg-surface"} ${dragOver === i && dragFrom !== i ? "ring-2 ring-accent" : ""}`}
          >
            <span className="hidden cursor-grab px-1 text-muted sm:block" aria-hidden="true">
              <Icon name="drag" size={18} />
            </span>
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
              onClick={() => void run(() => bridgeApi.post(`groups/${groupId}/queue/play`, { index: i }))}
              aria-label={`Speel ${item.title}`}
            >
              <Cover src={item.art} alt="" size={44} />
              <span className="min-w-0">
                <span className={`block truncate text-[15px] ${i === current ? "font-semibold text-accent" : "font-medium"}`}>{item.title}</span>
                <span className="block truncate text-sm text-muted">{item.artist}</span>
              </span>
            </button>
            <IconButton icon="up" label={`${item.title} omhoog`} size={18} disabled={i === 0} onClick={() => move(i, i - 1)} />
            <IconButton icon="down" label={`${item.title} omlaag`} size={18} disabled={i === queue.items.length - 1} onClick={() => move(i, i + 1)} />
            <IconButton icon="close" label={`${item.title} verwijderen`} size={18} onClick={() => remove(i)} />
          </li>
        ))}
      </ol>
    </div>
  );
}

type SpotifyQueue = { currently_playing: SpotifyTrack | null; queue: SpotifyTrack[] };

function SpotifyQueueList({ sonosGroupId }: { sonosGroupId?: string }) {
  const { run, mode, targetGroup } = useApp();
  const [data, setData] = useState<SpotifyQueue | null>(null);
  const [player, setPlayer] = useState<SpotifyPlayback | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const load = () => {
      spotifyApi.get<SpotifyQueue>("me/player/queue").then(setData, (e: Error) => setError(e.message));
      spotifyApi.get<SpotifyPlayback | { ok: true }>("me/player").then(
        (p) => setPlayer(p && "device" in p ? p : null),
        () => setPlayer(null),
      );
    };
    const first = setTimeout(load, 0);
    const t = setInterval(load, 8000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);

  // Speelt deze Sonos-kamer via míjn Spotify? (de Sonos heet in Spotify zoals de kamer)
  const mine =
    !sonosGroupId ||
    (!!player?.device?.name && !!targetGroup && targetGroup.name.toLowerCase().includes(player.device.name.toLowerCase()));

  const takeover = async () => {
    if (!sonosGroupId || !player?.item) return;
    setBusy(true);
    await run(
      () =>
        bridgeApi.post(`groups/${sonosGroupId}/takeover`, {
          trackUri: player.item!.uri,
          contextUri: player.context?.uri ?? null,
          positionMs: player.progress_ms ?? 0,
        }),
      { success: "Overgenomen: je kunt de wachtrij nu aanpassen" },
    );
    setBusy(false);
  };

  if (error) return <p className="rounded-2xl bg-surface p-4 text-sm">{error}</p>;
  if (!data || player === undefined) return <div className="flex justify-center py-16"><Spinner /></div>;

  if (sonosGroupId && !mine) {
    return (
      <Empty icon="queue" title="Speelt via de Spotify van iemand anders">
        Deze kamer speelt via Spotify Connect vanaf het account van een huisgenoot. Alleen die kan de Spotify-wachtrij zien. Je kunt wel pauzeren, overslaan en het volume regelen.
      </Empty>
    );
  }

  return (
    <div>
      {sonosGroupId ? (
        <div className="mb-4 rounded-2xl bg-surface p-4 text-sm">
          <p>
            <span className="font-medium">Speelt via Spotify Connect.</span>{" "}
            <span className="text-muted">Spotify laat deze wachtrij alleen bekijken.</span>
          </p>
          {mode === "bridge" && player?.item && (
            <Button variant="primary" icon="queue" className="mt-3" disabled={busy} onClick={() => void takeover()}>
              {busy ? <Spinner className="h-4 w-4" /> : "Overnemen naar Sonos-wachtrij"}
            </Button>
          )}
          {mode === "bridge" && (
            <p className="mt-2 text-xs text-muted">Daarna speelt hetzelfde verder, en kun je nummers verplaatsen en weghalen.</p>
          )}
        </div>
      ) : (
        <p className="mb-3 rounded-2xl bg-surface p-3 text-sm text-muted">
          De wachtrij van Spotify zelf: alleen bekijken en toevoegen. Speel je op een Sonos-kamer, dan kun je ook verplaatsen en weghalen.
        </p>
      )}
      {data.currently_playing && (
        <>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted">Nu</p>
          <SpotifyRow track={data.currently_playing} current />
        </>
      )}
      {data.queue?.length ? (
        <>
          <p className="mb-1 mt-4 text-xs font-semibold uppercase tracking-wider text-muted">Hierna</p>
          <ol>
            {data.queue.slice(0, 50).map((t, i) => (
              <SpotifyRow key={`${t.id}-${i}`} track={t} />
            ))}
          </ol>
        </>
      ) : (
        <p className="mt-4 text-sm text-muted">Er staat niets meer in de Spotify-wachtrij.</p>
      )}
    </div>
  );
}

function SpotifyRow({ track, current }: { track: SpotifyTrack; current?: boolean }) {
  return (
    <li className="flex list-none items-center gap-3 rounded-xl px-2 py-1.5">
      <Cover src={pickImage(track.album?.images, 64)} alt="" size={44} />
      <span className="min-w-0">
        <span className={`block truncate text-[15px] ${current ? "font-semibold text-accent" : "font-medium"}`}>{track.name}</span>
        <span className="block truncate text-sm text-muted">{artistNames(track.artists)}</span>
      </span>
    </li>
  );
}

export function QueueView() {
  const { targetGroup, target, mode } = useApp();
  if (targetGroup && mode === "cloud") return <BridgeOnly what="De Sonos-wachtrij">{null}</BridgeOnly>;
  if (targetGroup?.playback.source === "spotify-connect") return <SpotifyQueueList sonosGroupId={targetGroup.id} />;
  if (targetGroup) return <SonosQueueList groupId={targetGroup.id} />;
  if (target?.kind === "spotify") return <SpotifyQueueList />;
  return <Empty icon="queue" title="Kies eerst waar je afspeelt" />;
}
