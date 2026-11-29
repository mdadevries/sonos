import "server-only";

import { apiError } from "../errors";
import { mockBridge } from "../mock-bridge";
import { CloudError, NeedsBridge, SonosCloud, supportedByCloud } from "../sonos-cloud";
import { getEnv } from "./env";
import { cloudCaller, sonosConfig } from "./sonos-auth";

export type BridgeResult = { status: number; data: unknown; contentType?: string; raw?: ArrayBuffer };

const BRIDGE_TIMEOUT_MS = 3500;
const DOWN_RETRY_MS = 30_000;

// Onthoud even dat de bridge (bv. dichtgeklapte MacBook) weg is, zodat niet elk verzoek op een timeout wacht.
const g = globalThis as unknown as { __bridgeDownUntil?: number };

function withMode(result: BridgeResult, path: string, mode: "bridge" | "cloud"): BridgeResult {
  if (path === "state" || path === "rediscover") {
    if (result.status === 200 && result.data && typeof result.data === "object") {
      return { ...result, data: { ...(result.data as object), mode } };
    }
  }
  return result;
}

/**
 * Eén ingang voor alle Sonos-opdrachten:
 * 1. bridge thuis (alles kan), 2. anders Sonos-cloud (basis), 3. anders offline.
 */
export async function bridge(
  method: string,
  path: string,
  query: URLSearchParams = new URLSearchParams(),
  body?: unknown,
): Promise<BridgeResult> {
  const env = getEnv();
  const b = (body ?? {}) as Record<string, unknown>;

  if (env.bridgeUrl === "mock") return withMode(path === "art" ? notFound() : mockBridge(method, path, query, b), path, "bridge");
  if (env.bridgeUrl === "mock-cloud") {
    if (!supportedByCloud(method, path)) return needsBridge();
    return withMode(mockBridge(method, path, query, b), path, "cloud");
  }

  let offline: BridgeResult | null = null;
  if (env.bridgeUrl && env.bridgeSecret && (g.__bridgeDownUntil ?? 0) < Date.now()) {
    const result = await callBridge(env.bridgeUrl, env.bridgeSecret, method, path, query, body);
    if ((result.data as { code?: string } | null)?.code !== "bridge_offline") {
      g.__bridgeDownUntil = 0;
      return withMode(result, path, "bridge");
    }
    g.__bridgeDownUntil = Date.now() + DOWN_RETRY_MS;
    offline = result;
  }

  const cfg = sonosConfig();
  if (cfg?.refreshToken) {
    const cloud = new SonosCloud(cloudCaller(cfg), cfg.householdId);
    try {
      return withMode({ status: 200, data: await cloud.request(method, path, b) }, path, "cloud");
    } catch (e) {
      if (e instanceof NeedsBridge) return needsBridge();
      if (e instanceof CloudError) {
        const status = e.status === 401 ? 502 : e.status >= 500 ? 502 : e.status;
        return { status, data: apiError(e.status === 401 ? "sonos_not_connected" : "bridge_error", e.message) };
      }
      const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
      return { status: 503, data: apiError("bridge_offline", detail, "De Sonos-cloud reageert niet. Probeer het zo opnieuw.") };
    }
  }

  if (offline) return offline;
  if (!env.bridgeUrl) {
    return { status: 503, data: apiError("bridge_offline", "Geen BRIDGE_URL en geen Sonos-cloud ingesteld") };
  }
  if (!env.bridgeSecret) return { status: 503, data: apiError("bridge_unauthorized", "BRIDGE_SECRET is niet ingesteld") };
  return { status: 503, data: apiError("bridge_offline", "Bridge tijdelijk overgeslagen (was net offline)") };
}

function notFound(): BridgeResult {
  return { status: 404, data: { error: "Geen hoes" } };
}

function needsBridge(): BridgeResult {
  return { status: 409, data: apiError("needs_bridge") };
}

async function callBridge(
  bridgeUrl: string,
  secret: string,
  method: string,
  path: string,
  query: URLSearchParams,
  body: unknown,
): Promise<BridgeResult> {
  const qs = query.toString();
  const url = `${bridgeUrl}/${path}${qs ? `?${qs}` : ""}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${secret}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(BRIDGE_TIMEOUT_MS),
    });
  } catch (e) {
    const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    return { status: 503, data: apiError("bridge_offline", detail) };
  }

  const contentType = res.headers.get("content-type") ?? "";
  if (path === "art" && res.ok) {
    return { status: 200, data: null, contentType, raw: await res.arrayBuffer() };
  }
  // Tunnel bereikbaar maar bridge erachter niet (Cloudflare 502/530, Tailscale 502)
  if (!contentType.includes("application/json")) {
    return { status: 503, data: apiError("bridge_offline", `Tunnel gaf HTTP ${res.status}`) };
  }
  const data = (await res.json()) as Record<string, unknown>;
  if (res.status === 401) return { status: 502, data: apiError("bridge_unauthorized") };
  if (res.status === 429) return { status: 429, data: apiError("rate_limited", undefined, String(data.error ?? "")) };
  if (res.status >= 500) {
    return { status: 502, data: apiError("bridge_error", String(data.detail ?? ""), String(data.error ?? "")) };
  }
  if (res.status >= 400) {
    const msg = typeof data.error === "string" ? data.error : Array.isArray(data.detail) ? "Ongeldige invoer" : undefined;
    return { status: res.status, data: apiError("bad_request", undefined, msg) };
  }
  return { status: res.status, data };
}
