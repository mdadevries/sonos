"use client";

import { useEffect, useRef, useState } from "react";

import { spotifyApi } from "@/lib/client/api";
import { artistNames, pickImage } from "@/lib/format";
import type { SpotifyAlbum, SpotifyArtist, SpotifyPlaylist, SpotifyTrack } from "@/lib/types";

import { PinnedRow, TrackRow, Tile } from "./Rows";
import { useApp } from "./store";
import { Button, Empty, Icon, SectionTitle, Segmented, Spinner } from "./ui";

type Results = {
  tracks?: { items: SpotifyTrack[] };
  albums?: { items: (SpotifyAlbum | null)[] };
  artists?: { items: (SpotifyArtist | null)[] };
  playlists?: { items: (SpotifyPlaylist | null)[] };
};

type Kind = "all" | "track" | "album" | "artist" | "playlist";

const LINK_RE = /^https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album|playlist|artist)\/([A-Za-z0-9]+)/;

// Bewaar de laatste zoekopdracht als je even naar een album en terug gaat.
let lastQuery = "";
let lastKind: Kind = "all";

export function SearchView() {
  const { go, play } = useApp();
  const [q, setQ] = useState(lastQuery);
  const [kind, setKind] = useState<Kind>(lastKind);
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    lastQuery = q;
    lastKind = kind;
  }, [q, kind]);

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const link = LINK_RE.exec(q.trim());

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2 || LINK_RE.test(query)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setResults(null);
      return;
    }
    const controller = { cancelled: false };
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const types = kind === "all" ? "track,album,artist,playlist" : kind;
        const data = await spotifyApi.get<Results>(`search?q=${encodeURIComponent(query)}&type=${types}&limit=10`);
        if (!controller.cancelled) setResults(data);
      } catch (e) {
        if (!controller.cancelled) setError(e instanceof Error ? e.message : "Zoeken mislukt");
      } finally {
        if (!controller.cancelled) setLoading(false);
      }
    }, 300);
    return () => {
      controller.cancelled = true;
      clearTimeout(timer);
    };
  }, [q, kind]);

  const tracks = results?.tracks?.items ?? [];
  const albums = (results?.albums?.items ?? []).filter(Boolean) as SpotifyAlbum[];
  const artists = (results?.artists?.items ?? []).filter(Boolean) as SpotifyArtist[];
  const playlists = (results?.playlists?.items ?? []).filter(Boolean) as SpotifyPlaylist[];
  const nothing = results && !tracks.length && !albums.length && !artists.length && !playlists.length;

  return (
    <div>
      <form role="search" onSubmit={(e) => e.preventDefault()} className="sticky top-0 z-10 -mx-1 bg-bg px-1 pb-3 pt-1">
        <label className="flex min-h-12 items-center gap-2 rounded-2xl bg-surface px-4 focus-within:ring-2 focus-within:ring-accent">
          <Icon name="search" size={20} className="text-muted" />
          <span className="sr-only">Zoek op Spotify</span>
          <input
            ref={inputRef}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nummers, albums, artiesten, playlists of een Spotify-link"
            className="h-12 w-full bg-transparent text-base outline-none placeholder:text-muted focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden"
            enterKeyHint="search"
            autoComplete="off"
          />
          {loading && <Spinner className="h-4 w-4" />}
        </label>
        <div className="mt-3">
          <Segmented
            label="Soort resultaat"
            value={kind}
            onChange={setKind}
            options={[
              { value: "all", label: "Alles" },
              { value: "track", label: "Nummers" },
              { value: "album", label: "Albums" },
              { value: "artist", label: "Artiesten" },
              { value: "playlist", label: "Playlists" },
            ]}
          />
        </div>
      </form>

      {link && (
        <div className="rounded-2xl bg-surface p-4">
          <p className="text-sm">Spotify-link herkend ({link[1]}).</p>
          <div className="mt-3 flex gap-2">
            {link[1] === "artist" ? (
              <Button variant="primary" onClick={() => go({ name: "detail", kind: "artist", id: link[2], title: "Artiest", uri: `spotify:artist:${link[2]}` })}>
                Open artiest
              </Button>
            ) : (
              <>
                <Button variant="primary" icon="play" onClick={() => void play({ uri: `spotify:${link[1]}:${link[2]}` })}>
                  Afspelen
                </Button>
                <Button icon="queue" onClick={() => void play({ uri: `spotify:${link[1]}:${link[2]}`, mode: "queue" })}>
                  In wachtrij
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {error && <p className="rounded-2xl bg-surface p-4 text-sm">{error}</p>}
      {!q && !link && <PinnedRow />}
      {!q && !link && (
        <Empty icon="search" title="Zoek op Spotify">
          Spotify geeft maximaal 10 resultaten per soort. Wees dus specifiek, of plak een link uit de Spotify-app.
        </Empty>
      )}
      {nothing && <Empty title={`Niets gevonden voor “${q}”`}>Probeer een andere spelling.</Empty>}

      {tracks.length > 0 && (
        <>
          <SectionTitle>Nummers</SectionTitle>
          <ul>
            {tracks.map((t) => (
              <TrackRow key={t.id} track={t} />
            ))}
          </ul>
        </>
      )}
      {artists.length > 0 && (
        <>
          <SectionTitle>Artiesten</SectionTitle>
          <Grid>
            {artists.map((a) => (
              <Tile key={a.id} title={a.name} subtitle="Artiest" image={pickImage(a.images)} round onOpen={() => go({ name: "detail", kind: "artist", id: a.id, title: a.name, uri: a.uri })} />
            ))}
          </Grid>
        </>
      )}
      {albums.length > 0 && (
        <>
          <SectionTitle>Albums</SectionTitle>
          <Grid>
            {albums.map((a) => (
              <Tile
                key={a.id}
                title={a.name}
                subtitle={artistNames(a.artists)}
                image={pickImage(a.images)}
                playUri={a.uri}
                pin={{ uri: a.uri, id: a.id, kind: "album", name: a.name, image: pickImage(a.images), subtitle: artistNames(a.artists) }}
                onOpen={() => go({ name: "detail", kind: "album", id: a.id, title: a.name, uri: a.uri })}
              />
            ))}
          </Grid>
        </>
      )}
      {playlists.length > 0 && (
        <>
          <SectionTitle>Playlists</SectionTitle>
          <Grid>
            {playlists.map((p) => (
              <Tile
                key={p.id}
                title={p.name}
                subtitle={p.owner?.display_name ?? ""}
                image={pickImage(p.images)}
                playUri={p.uri}
                pin={{ uri: p.uri, id: p.id, kind: "playlist", name: p.name, image: pickImage(p.images), subtitle: p.owner?.display_name }}
                onOpen={() => go({ name: "detail", kind: "playlist", id: p.id, title: p.name, uri: p.uri })}
              />
            ))}
          </Grid>
        </>
      )}
    </div>
  );
}

export function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{children}</div>;
}
