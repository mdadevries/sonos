"use client";

import { useState } from "react";

import { artistNames, formatDuration, pickImage } from "@/lib/format";
import type { SpotifyTrack } from "@/lib/types";

import { type PlayRequest, useApp } from "./store";
import { Cover, IconButton, Sheet } from "./ui";

/** Menu met "nu afspelen / hierna / wachtrij" voor alles wat speelbaar is. */
export function PlayMenu({ title, request, open, onClose }: { title: string; request: PlayRequest; open: boolean; onClose: () => void }) {
  const { play, targetLabel } = useApp();
  const go = (mode: PlayRequest["mode"]) => {
    onClose();
    void play({ ...request, mode, ...(mode === "play" ? {} : { contextUri: undefined, offsetIndex: undefined }) });
  };
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <p className="-mt-2 mb-3 text-sm text-muted">Op {targetLabel}</p>
      <div className="grid gap-2">
        <button type="button" onClick={() => go("play")} className="min-h-12 rounded-xl bg-accent px-4 text-left font-medium text-accent-fg">
          Nu afspelen
        </button>
        <button type="button" onClick={() => go("next")} className="min-h-12 rounded-xl bg-surface px-4 text-left font-medium hover:bg-surface-2">
          Speel hierna
        </button>
        <button type="button" onClick={() => go("queue")} className="min-h-12 rounded-xl bg-surface px-4 text-left font-medium hover:bg-surface-2">
          Achteraan in wachtrij
        </button>
      </div>
    </Sheet>
  );
}

export function TrackRow({ track, index, contextUri, showArt = true }: { track: SpotifyTrack; index?: number; contextUri?: string; showArt?: boolean }) {
  const { play, now } = useApp();
  const [menu, setMenu] = useState(false);
  const isCurrent = now?.spotifyUri === track.uri;
  const request: PlayRequest = contextUri != null && index != null ? { uri: track.uri, contextUri, offsetIndex: index } : { uri: track.uri };
  return (
    <li className="group flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-surface">
      <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => void play(request)} aria-label={`Speel ${track.name}`}>
        {showArt ? (
          <Cover src={pickImage(track.album?.images, 64)} alt="" size={44} />
        ) : (
          <span className="w-6 text-center text-sm tabular-nums text-muted">{(index ?? 0) + 1}</span>
        )}
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[15px] ${isCurrent ? "font-semibold text-accent" : "font-medium"}`}>{track.name}</span>
          <span className="block truncate text-sm text-muted">
            {track.explicit && <span className="mr-1 rounded bg-surface-2 px-1 text-[10px] font-bold">E</span>}
            {artistNames(track.artists)}
          </span>
        </span>
        <span className="hidden text-xs tabular-nums text-muted sm:inline">{formatDuration(track.duration_ms)}</span>
      </button>
      <IconButton icon="more" label={`Meer opties voor ${track.name}`} onClick={() => setMenu(true)} size={20} />
      <PlayMenu title={track.name} request={request} open={menu} onClose={() => setMenu(false)} />
    </li>
  );
}

/** Tegel voor album/playlist/artiest. */
export function Tile({
  title,
  subtitle,
  image,
  round,
  onOpen,
  playUri,
}: {
  title: string;
  subtitle?: string;
  image: string | null;
  round?: boolean;
  onOpen: () => void;
  playUri?: string;
}) {
  const { play } = useApp();
  return (
    <div className="group relative min-w-0">
      <button type="button" onClick={onOpen} className="block w-full text-left" aria-label={`Open ${title}`}>
        <Cover src={image} alt="" size="full" rounded={round ? "rounded-full" : "rounded-xl"} />
        <span className="mt-2 block truncate text-sm font-medium">{title}</span>
        {subtitle && <span className="block truncate text-xs text-muted">{subtitle}</span>}
      </button>
      {playUri && (
        <div className="absolute right-2 top-2 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          <IconButton icon="play" label={`Speel ${title}`} variant="solid" size={18} className="!h-10 !min-h-10 !w-10 !min-w-10 shadow sm:!h-11 sm:!w-11" onClick={() => void play({ uri: playUri })} />
        </div>
      )}
    </div>
  );
}
