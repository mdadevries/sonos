import "server-only";

import { apiError, spotifyErrorCode } from "../errors";
import { getEnv } from "./env";
import { type Session, writeSession } from "./session";

export const SPOTIFY_SCOPES = [
  "user-read-private",
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-read-currently-playing",
  "user-read-recently-played",
  "playlist-read-private",
  "playlist-read-collaborative",
  "user-library-read",
].join(" ");

const TOKEN_URL = "https://accounts.spotify.com/api/token";
const API = "https://api.spotify.com/v1";

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
};

export async function exchangeCode(code: string, verifier: string, redirectUri: string): Promise<TokenResponse> {
  const env = getEnv();
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: env.spotifyClientId,
      code_verifier: verifier,
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Token-uitwisseling mislukt (${res.status}): ${await res.text()}`);
  return res.json();
}

async function refresh(session: Session): Promise<Session | null> {
  const env = getEnv();
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: session.refreshToken,
      client_id: env.spotifyClientId,
    }),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const data: TokenResponse = await res.json();
  return {
    ...session,
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? session.refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
}

export type SpotifyResult = { status: number; data: unknown };

/**
 * Roep de Spotify Web API aan namens de ingelogde gebruiker.
 * Ververst het token automatisch (vooraf als het bijna verloopt, of na een 401).
 */
export async function spotify(session: Session, path: string, init: RequestInit = {}): Promise<SpotifyResult> {
  let current = session;
  if (current.expiresAt - 60_000 < Date.now()) {
    const refreshed = await refresh(current);
    if (!refreshed) return { status: 401, data: apiError("token_expired") };
    current = refreshed;
    await writeSession(current);
  }

  const call = (token: string) =>
    fetch(`${API}${path}`, {
      ...init,
      headers: {
        ...(init.headers ?? {}),
        Authorization: `Bearer ${token}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      cache: "no-store",
    });

  let res = await call(current.accessToken);
  if (res.status === 401) {
    const refreshed = await refresh(current);
    if (!refreshed) return { status: 401, data: apiError("token_expired") };
    await writeSession(refreshed);
    res = await call(refreshed.accessToken);
  }

  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text.slice(0, 200) };
    }
  }
  if (res.ok) return { status: res.status === 204 ? 200 : res.status, data: body ?? { ok: true } };

  const code = spotifyErrorCode(res.status, body);
  const detail = (body as { error?: { message?: string } } | null)?.error?.message;
  const headers = res.headers.get("retry-after");
  return {
    status: res.status,
    data: { ...apiError(code, detail), ...(headers ? { retryAfter: Number(headers) } : {}) },
  };
}

export async function fetchMe(accessToken: string) {
  const res = await fetch(`${API}/me`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  if (!res.ok) throw new Error(`Profiel ophalen mislukt (${res.status})`);
  return (await res.json()) as { id: string; display_name?: string; images?: { url: string }[] };
}
