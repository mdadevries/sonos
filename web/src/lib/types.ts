// Gedeelde types tussen server (API-routes), mock-bridge en UI.

export type PairInfo = { role: "L" | "R"; partnerId: string } | null;

export type Speaker = {
  id: string;
  name: string;
  ip: string;
  model: string;
  volume: number;
  mute: boolean;
  groupId: string;
  isCoordinator: boolean;
  pair: PairInfo;
  /** Sonos-huishouden: S1 en S2 zijn aparte huishoudens en kunnen niet samen groeperen */
  household?: string | null;
  system?: "S1" | "S2" | null;
};

export type PlaybackState = "playing" | "paused" | "stopped" | "loading";
export type RepeatMode = "off" | "all" | "one";
export type SonosSource =
  | "queue"
  | "radio"
  | "spotify-connect"
  | "line-in"
  | "tv"
  | "airplay"
  | "web"
  | "none"
  | "unknown";

export type SonosTrack = {
  title: string;
  artist: string | null;
  album: string | null;
  station: string | null;
  art: string | null;
  durationMs: number | null;
  positionMs: number | null;
  spotifyUri: string | null;
};

export type Group = {
  id: string;
  coordinatorId: string;
  name: string;
  memberIds: string[];
  volume: number;
  mute: boolean;
  sleepTimerSeconds: number | null;
  playback: {
    state: PlaybackState;
    source: SonosSource;
    shuffle: boolean;
    repeat: RepeatMode;
    queuePosition: number | null;
    track: SonosTrack | null;
  };
};

export type BridgeState = {
  speakers: Speaker[];
  groups: Group[];
  updatedAt: number;
  /** "bridge" = alles kan; "cloud" = via Sonos-cloud, zonder wachtrij/EQ/wekkers/Spotify-op-Sonos */
  mode?: "bridge" | "cloud";
};

export type QueueItem = {
  index: number;
  title: string;
  artist: string | null;
  album: string | null;
  art: string | null;
  spotifyUri: string | null;
};

export type SonosQueue = { items: QueueItem[]; currentIndex: number | null };

export type Favorite = { id: string; title: string; description: string | null; art: string | null };
export type RadioStation = { id: string; title: string; subtitle: string | null; art: string | null };

export type Eq = {
  bass: number;
  treble: number;
  loudness: boolean;
  nightMode: boolean | null;
  dialogMode: boolean | null;
};

export type Recurrence = "DAILY" | "WEEKDAYS" | "WEEKENDS" | "ONCE" | `ON_${string}`;

export type Alarm = {
  id: string;
  speakerId: string | null;
  time: string;
  durationMinutes: number;
  recurrence: Recurrence;
  enabled: boolean;
  volume: number;
  includeGrouped: boolean;
  sound: "chime" | "favorite";
};

export type AlarmInput = Omit<Alarm, "id" | "sound"> & { speakerId: string; favoriteId?: string | null; keepProgram?: boolean };

// ---- Spotify (alleen de velden die we gebruiken)
export type SpotifyImage = { url: string; width: number | null; height: number | null };

export type SpotifyArtist = { id: string; name: string; uri: string; images?: SpotifyImage[] };
export type SpotifyAlbum = {
  id: string;
  name: string;
  uri: string;
  images: SpotifyImage[];
  artists: SpotifyArtist[];
  release_date?: string;
};
export type SpotifyTrack = {
  id: string;
  name: string;
  uri: string;
  duration_ms: number;
  artists: SpotifyArtist[];
  album: SpotifyAlbum;
  explicit?: boolean;
};
export type SpotifyPlaylist = {
  id: string;
  name: string;
  uri: string;
  images: SpotifyImage[] | null;
  owner: { display_name?: string; id: string };
  tracks?: { total: number };
  items?: { total: number };
};

export type SpotifyDevice = {
  id: string | null;
  name: string;
  type: string;
  is_active: boolean;
  is_restricted: boolean;
  volume_percent: number | null;
  supports_volume?: boolean;
};

export type SpotifyPlayback = {
  device: SpotifyDevice;
  is_playing: boolean;
  shuffle_state: boolean;
  repeat_state: "off" | "context" | "track";
  progress_ms: number | null;
  item: SpotifyTrack | null;
  currently_playing_type?: string;
  context?: { uri: string; type?: string } | null;
} | null;

export type SessionUser = { id: string; name: string; image: string | null };

export type ApiError = { error: string; code?: ErrorCode; detail?: string };

export type ErrorCode =
  | "not_logged_in"
  | "not_allowed"
  | "token_expired"
  | "premium_required"
  | "no_active_device"
  | "restricted_device"
  | "rate_limited"
  | "bridge_offline"
  | "bridge_unauthorized"
  | "bridge_error"
  | "spotify_error"
  | "bad_request"
  | "not_allowed_now"
  | "needs_bridge"
  | "sonos_not_connected";
