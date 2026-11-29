import "server-only";

import { CLOUD_API, type CloudCall, CloudError } from "../sonos-cloud";

/**
 * Sonos-cloud: één koppeling voor het hele huis (het Sonos-account van wie de speakers instelde).
 * Geen database: de refresh token staat als env-variabele in Vercel, het access token
 * (24 uur geldig) houden we in het geheugen van de server.
 */
export const SONOS_AUTH_URL = "https://api.sonos.com/login/v3/oauth";
const SONOS_TOKEN_URL = "https://api.sonos.com/login/v3/oauth/access";

export type SonosConfig = { clientId: string; clientSecret: string; refreshToken: string | null; householdId: string | null };

export function sonosConfig(): SonosConfig | null {
  const clientId = process.env.SONOS_CLIENT_ID;
  const clientSecret = process.env.SONOS_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  return {
    clientId,
    clientSecret,
    refreshToken: process.env.SONOS_REFRESH_TOKEN || null,
    householdId: process.env.SONOS_HOUSEHOLD_ID || null,
  };
}

type TokenResponse = { access_token: string; refresh_token?: string; expires_in: number };

async function tokenRequest(cfg: SonosConfig, params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(SONOS_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
    },
    body: new URLSearchParams(params),
    cache: "no-store",
  });
  if (!res.ok) throw new CloudError(`Sonos-login mislukt (${res.status}): ${(await res.text()).slice(0, 200)}`, res.status);
  return res.json();
}

export function exchangeSonosCode(cfg: SonosConfig, code: string, redirectUri: string) {
  return tokenRequest(cfg, { grant_type: "authorization_code", code, redirect_uri: redirectUri });
}

const g = globalThis as unknown as { __sonosToken?: { token: string; exp: number } };

async function accessToken(cfg: SonosConfig, force = false): Promise<string> {
  if (!cfg.refreshToken) throw new CloudError("SONOS_REFRESH_TOKEN ontbreekt", 401);
  const cached = g.__sonosToken;
  if (!force && cached && cached.exp - 60_000 > Date.now()) return cached.token;
  const data = await tokenRequest(cfg, { grant_type: "refresh_token", refresh_token: cfg.refreshToken });
  if (data.refresh_token && data.refresh_token !== cfg.refreshToken) {
    console.warn("Sonos gaf een nieuwe refresh token. Werkt de cloud straks niet meer, koppel dan opnieuw via Meer → Sonos koppelen.");
  }
  g.__sonosToken = { token: data.access_token, exp: Date.now() + data.expires_in * 1000 };
  return data.access_token;
}

export function cloudCaller(cfg: SonosConfig): CloudCall {
  return async (method, path, body) => {
    const send = async (force: boolean) => {
      const token = await accessToken(cfg, force);
      return fetch(`${CLOUD_API}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          "X-Sonos-Api-Key": cfg.clientId,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : method === "GET" ? undefined : "",
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
    };
    let res = await send(false);
    if (res.status === 401) res = await send(true);
    const text = await res.text();
    let data: unknown = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = {};
    }
    if (!res.ok) {
      const err = data as { errorCode?: string; reason?: string };
      throw new CloudError(`Sonos-cloud: ${err.errorCode ?? res.status}${err.reason ? ` (${err.reason})` : ""}`, res.status);
    }
    return data;
  };
}
