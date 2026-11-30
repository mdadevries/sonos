"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { bridgeApi, spotifyApi } from "@/lib/client/api";
import { artistNames, pickImage } from "@/lib/format";
import type { Favorite, RadioStation, SpotifyAlbum, SpotifyArtist, SpotifyPlaylist, SpotifyTrack } from "@/lib/types";

import { PinButton, PinnedRow, TrackRow, Tile } from "./Rows";
import { BridgeOnly } from "./Status";
import { Grid } from "./Search";
import { useApp, type View } from "./store";
import { Ambient, Button, Cover, Empty, Icon, IconButton, Segmented, Spinner } from "./ui";

type Tab = "playlists" | "recent" | "liked" | "favorites" | "radio";
let lastTab: Tab = "playlists";

type Paging<T> = { items: T[]; next: string | null; total?: number };

function useLoad<T>(load: () => Promise<T>, key: string) {
  const [result, setResult] = useState<{ key: string; data: T | null; error: Error | null }>({ key: "", data: null, error: null });
  const [nonce, setNonce] = useState(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  const runKey = `${key}#${nonce}`;
  useEffect(() => {
    let cancelled = false;
    loadRef.current().then(
      (data) => !cancelled && setResult({ key: runKey, data, error: null }),
      (error: Error) => !cancelled && setResult({ key: runKey, data: null, error }),
    );
    return () => {
      cancelled = true;
    };
  }, [runKey]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const fresh = result.key.split("#")[0] === key;
  return {
    data: fresh ? result.data : null,
    error: result.key === runKey ? result.error : null,
    loading: result.key !== runKey,
    reload,
  };
}

function Loading() {
  return (
    <div className="flex justify-center py-16">
      <Spinner />
    </div>
  );
}

function ErrorBox({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div className="rounded-2xl bg-surface p-4 text-sm">
      <p>{error.message}</p>
      <Button className="mt-3" icon="refresh" onClick={retry}>
        Opnieuw
      </Button>
    </div>
  );
}

type Who = "all" | "mine" | "followed";
let lastWho: Who = "all";

function Playlists() {
  const { go, user } = useApp();
  const [items, setItems] = useState<SpotifyPlaylist[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [who, setWho] = useState<Who>(lastWho);
  const { error, loading, reload } = useLoad(async () => {
    const data = await spotifyApi.get<Paging<SpotifyPlaylist>>("me/playlists?limit=50");
    setItems(data.items.filter(Boolean));
    setNext(data.next);
    return data;
  }, "playlists");
  const more = async () => {
    if (!next) return;
    const url = new URL(next);
    const data = await spotifyApi.get<Paging<SpotifyPlaylist>>(`me/playlists${url.search}`);
    setItems((cur) => [...cur, ...data.items.filter(Boolean)]);
    setNext(data.next);
  };
  if (loading && !items.length) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!items.length) return <Empty title="Nog geen playlists" />;
  const needle = q.trim().toLowerCase();
  const shown = items.filter((p) => {
    if (who === "mine" && p.owner?.id !== user.id) return false;
    if (who === "followed" && p.owner?.id === user.id) return false;
    return !needle || p.name.toLowerCase().includes(needle);
  });
  return (
    <>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="flex min-h-11 flex-1 items-center gap-2 rounded-full bg-surface px-4 focus-within:ring-2 focus-within:ring-accent">
          <Icon name="search" size={18} className="text-muted" />
          <span className="sr-only">Zoek in je playlists</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zoek in je playlists" className="h-11 w-full bg-transparent text-sm outline-none placeholder:text-muted focus-visible:outline-none" />
        </label>
        <Segmented
          label="Welke playlists"
          value={who}
          onChange={(v) => {
            lastWho = v;
            setWho(v);
          }}
          options={[
            { value: "all", label: "Alles" },
            { value: "mine", label: "Van mij" },
            { value: "followed", label: "Gevolgd" },
          ]}
        />
      </div>
      {!shown.length && <Empty title="Geen playlists gevonden">Probeer een ander woord of filter.</Empty>}
      <Grid>
        {shown.map((p) => (
          <Tile
            key={p.id}
            title={p.name}
            subtitle={`${p.items?.total ?? p.tracks?.total ?? 0} nummers`}
            image={pickImage(p.images)}
            playUri={p.uri}
            pin={{ uri: p.uri, id: p.id, kind: "playlist", name: p.name, image: pickImage(p.images), subtitle: p.owner?.id === user.id ? "Van mij" : p.owner?.display_name }}
            onOpen={() => go({ name: "detail", kind: "playlist", id: p.id, title: p.name, uri: p.uri })}
          />
        ))}
      </Grid>
      {next && (
        <div className="mt-6 flex justify-center">
          <Button onClick={() => void more()}>Meer laden</Button>
        </div>
      )}
    </>
  );
}

function Recent() {
  const { data, error, loading, reload } = useLoad(
    () => spotifyApi.get<{ items: { track: SpotifyTrack; played_at: string }[] }>("me/player/recently-played?limit=50"),
    "recent",
  );
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const seen = new Set<string>();
  const tracks = (data?.items ?? []).map((i) => i.track).filter((t) => t && !seen.has(t.id) && seen.add(t.id));
  if (!tracks.length) return <Empty title="Nog niets afgespeeld" />;
  return (
    <ul>
      {tracks.map((t) => (
        <TrackRow key={t.id} track={t} />
      ))}
    </ul>
  );
}

function Liked() {
  const { data, error, loading, reload } = useLoad(() => spotifyApi.get<Paging<{ track: SpotifyTrack }>>("me/tracks?limit=50"), "liked");
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const tracks = (data?.items ?? []).map((i) => i.track).filter(Boolean);
  if (!tracks.length) return <Empty title="Nog geen opgeslagen nummers" />;
  return (
    <ul>
      {tracks.map((t) => (
        <TrackRow key={t.id} track={t} />
      ))}
    </ul>
  );
}

function NeedsSonos({ children }: { children: React.ReactNode }) {
  const { bridgeStatus, targetGroup } = useApp();
  if (bridgeStatus === "offline") {
    return <Empty icon="wifi" title="Alleen met de bridge">Sonos-favorieten en radio lopen via de bridge thuis, en die is nu offline.</Empty>;
  }
  return (
    <>
      {!targetGroup && <p className="mb-3 rounded-2xl bg-surface p-3 text-sm">Kies eerst een Sonos-kamer (knop onderaan) om dit af te spelen.</p>}
      {children}
    </>
  );
}

function Favorites() {
  const { targetGroup, run } = useApp();
  const { data, error, loading, reload } = useLoad(() => bridgeApi.get<{ items: Favorite[] }>("favorites"), "favorites");
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const items = data?.items ?? [];
  if (!items.length) return <Empty icon="star" title="Geen Sonos-favorieten">Favorieten maak je in de S1-app. Ze verschijnen hier automatisch. Tip: zet je favoriete Spotify-playlists erin, dan kun je ze ook zonder bridge op Sonos afspelen.</Empty>;
  return (
    <ul className="space-y-1">
      {items.map((f) => (
        <li key={f.id}>
          <button
            type="button"
            disabled={!targetGroup}
            onClick={() => targetGroup && void run(() => bridgeApi.post(`groups/${targetGroup.id}/favorite`, { favoriteId: f.id }))}
            className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 text-left hover:bg-surface disabled:opacity-50"
          >
            <Cover src={f.art} alt="" size={44} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{f.title}</span>
              {f.description && <span className="block truncate text-sm text-muted">{f.description}</span>}
            </span>
            <Icon name="play" size={18} className="text-muted" />
          </button>
        </li>
      ))}
      <li className="pt-2">
        <Button variant="ghost" icon="refresh" onClick={() => void bridgeApi.get("favorites?refresh=true").then(reload, reload)}>
          Vernieuwen
        </Button>
      </li>
    </ul>
  );
}

function Radio() {
  const { targetGroup, run } = useApp();
  const [q, setQ] = useState("");
  const [items, setItems] = useState<RadioStation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await bridgeApi.get<{ items: RadioStation[] }>(`radio/search?q=${encodeURIComponent(query)}`);
        if (!cancelled) setItems(data.items);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Zoeken mislukt");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);
  return (
    <div>
      <label className="mb-3 flex min-h-12 items-center gap-2 rounded-2xl bg-surface px-4 focus-within:ring-2 focus-within:ring-accent">
        <Icon name="radio" size={20} className="text-muted" />
        <span className="sr-only">Zoek radiozender</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zoek een zender, bv. NPO Radio 2" className="h-12 w-full bg-transparent outline-none placeholder:text-muted focus-visible:outline-none" />
        {loading && <Spinner className="h-4 w-4" />}
      </label>
      {error && <p className="text-sm text-muted">{error}</p>}
      <ul className="space-y-1">
        {items.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              disabled={!targetGroup}
              onClick={() => targetGroup && void run(() => bridgeApi.post(`groups/${targetGroup.id}/radio`, { stationId: s.id, title: s.title }))}
              className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 text-left hover:bg-surface disabled:opacity-50"
            >
              <Cover src={s.art} alt="" size={44} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{s.title}</span>
                {s.subtitle && <span className="block truncate text-sm text-muted">{s.subtitle}</span>}
              </span>
              <Icon name="play" size={18} className="text-muted" />
            </button>
          </li>
        ))}
      </ul>
      {!items.length && q.trim().length < 2 && <Empty icon="radio" title="Radio via TuneIn">Zoek een zender en tik om af te spelen op {targetGroup?.name ?? "je Sonos"}.</Empty>}
    </div>
  );
}

export function LibraryView() {
  const [tab, setTab] = useState<Tab>(lastTab);
  return (
    <div>
      <PinnedRow hint />
      <div className="mb-5">
        <Segmented
          label="Bibliotheek"
          value={tab}
          onChange={(v) => {
            lastTab = v;
            setTab(v);
          }}
          options={[
            { value: "playlists", label: "Playlists" },
            { value: "recent", label: "Recent" },
            { value: "liked", label: "Opgeslagen" },
            { value: "favorites", label: "Sonos-favorieten" },
            { value: "radio", label: "Radio" },
          ]}
        />
      </div>
      {tab === "playlists" && <Playlists />}
      {tab === "recent" && <Recent />}
      {tab === "liked" && <Liked />}
      {tab === "favorites" && (
        <NeedsSonos>
          <Favorites />
        </NeedsSonos>
      )}
      {tab === "radio" && (
        <NeedsSonos>
          <BridgeOnly what="Radio zoeken">
            <Radio />
          </BridgeOnly>
        </NeedsSonos>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- detail (album / playlist / artiest)
type DetailView = Extract<View, { name: "detail" }>;

type DetailData = {
  title: string;
  subtitle: string;
  image: string | null;
  tracks: SpotifyTrack[];
  albums: SpotifyAlbum[];
  note: string | null;
};

async function loadDetail(v: DetailView): Promise<DetailData> {
  if (v.kind === "album") {
    const a = await spotifyApi.get<SpotifyAlbum & { tracks: Paging<Omit<SpotifyTrack, "album">> }>(`albums/${v.id}`);
    return {
      title: a.name,
      subtitle: `${artistNames(a.artists)}${a.release_date ? ` · ${a.release_date.slice(0, 4)}` : ""}`,
      image: pickImage(a.images, 300),
      tracks: a.tracks.items.map((t) => ({ ...t, album: a })),
      albums: [],
      note: null,
    };
  }
  if (v.kind === "playlist") {
    // 1) het volledige playlist-object (bevat soms al de nummers), 2) /items, 3) uitleg
    type Entry = { item?: SpotifyTrack | null; track?: SpotifyTrack | null };
    type Full = SpotifyPlaylist & { description?: string; items?: { items?: Entry[]; total?: number }; tracks?: { items?: Entry[]; total?: number } };
    const toTracks = (entries?: Entry[]) => (entries ?? []).map((e) => e.item ?? e.track).filter((t): t is SpotifyTrack => !!t?.id);
    const p = await spotifyApi.get<Full>(`playlists/${v.id}`);
    let tracks = toTracks(p.items?.items ?? p.tracks?.items);
    const total = p.items?.total ?? p.tracks?.total ?? 0;
    let note: string | null = null;
    if (!tracks.length && total !== 0) {
      try {
        const page = await spotifyApi.get<Paging<Entry>>(`playlists/${v.id}/items?limit=100`);
        tracks = toTracks(page.items);
      } catch {
        note =
          "Spotify toont de nummers alleen van playlists die je zelf maakte of waaraan je meewerkt. Afspelen werkt wel: zet hem op een Sonos-kamer, dan zie je de nummers in de wachtrij.";
      }
    }
    return {
      title: p.name,
      subtitle: [p.owner?.display_name, total ? `${total} nummers` : null].filter(Boolean).join(" · "),
      image: pickImage(p.images, 300),
      tracks,
      albums: [],
      note,
    };
  }
  const [artist, albums] = await Promise.all([
    spotifyApi.get<SpotifyArtist>(`artists/${v.id}`),
    spotifyApi.get<Paging<SpotifyAlbum>>(`artists/${v.id}/albums?include_groups=album,single&limit=20`),
  ]);
  return { title: artist.name, subtitle: "Artiest", image: pickImage(artist.images, 300), tracks: [], albums: albums.items, note: null };
}

export function DetailPage({ view }: { view: DetailView }) {
  const { back, play, go } = useApp();
  const { data, error, loading, reload } = useLoad(() => loadDetail(view), `${view.kind}:${view.id}`);
  return (
    <div>
      <IconButton icon="chevronLeft" label="Terug" onClick={back} className="-ml-2 mb-2" />
      {loading && !data && <Loading />}
      {error && <ErrorBox error={error} retry={reload} />}
      {data && (
        <>
          <header className="relative isolate mb-6 flex flex-col gap-5 sm:flex-row sm:items-end">
            <Ambient src={data.image} className="-inset-x-8 -top-16 bottom-0 opacity-20 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
            <div className="w-40 sm:w-48">
              <Cover src={data.image} alt="" size="full" rounded={view.kind === "artist" ? "rounded-full" : "rounded-2xl"} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">{{ album: "Album", playlist: "Playlist", artist: "Artiest" }[view.kind]}</p>
              <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{data.title}</h1>
              <p className="mt-1 text-muted">{data.subtitle}</p>
              {view.kind !== "artist" && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Button variant="primary" icon="play" onClick={() => void play({ uri: view.uri })}>
                    Afspelen
                  </Button>
                  <Button icon="queue" onClick={() => void play({ uri: view.uri, mode: "queue" })}>
                    In wachtrij
                  </Button>
                  <PinButton
                    pin={{ uri: view.uri, id: view.id, kind: view.kind as "playlist" | "album", name: data.title, image: data.image, subtitle: view.kind === "album" ? data.subtitle.split(" · ")[0] : undefined }}
                    className="!h-11 !w-11 !bg-surface !shadow-none"
                  />
                </div>
              )}
            </div>
          </header>
          {data.note && <p className="mb-4 rounded-2xl bg-surface p-4 text-sm text-muted">{data.note}</p>}
          {data.tracks.length > 0 && (
            <ul>
              {data.tracks.map((t, i) => (
                <TrackRow key={`${t.id}-${i}`} track={t} index={i} contextUri={view.uri} showArt={view.kind !== "album"} />
              ))}
            </ul>
          )}
          {data.albums.length > 0 && (
            <Grid>
              {data.albums.map((a) => (
                <Tile
                  key={a.id}
                  title={a.name}
                  subtitle={a.release_date?.slice(0, 4)}
                  image={pickImage(a.images)}
                  playUri={a.uri}
                  pin={{ uri: a.uri, id: a.id, kind: "album", name: a.name, image: pickImage(a.images), subtitle: data.title }}
                  onOpen={() => go({ name: "detail", kind: "album", id: a.id, title: a.name, uri: a.uri })}
                />
              ))}
            </Grid>
          )}
          {view.kind === "artist" && (
            <p className="mt-6 text-xs text-muted">Populaire nummers per artiest zijn uit de Spotify-API gehaald voor apps zoals deze. Kies een album of single.</p>
          )}
        </>
      )}
    </div>
  );
}
