import "server-only";

import { apiError } from "../errors";
import { mockBridge } from "../mock-bridge";
import { getEnv } from "./env";

export type BridgeResult = { status: number; data: unknown; contentType?: string; raw?: ArrayBuffer };

const TIMEOUT_MS = 5000;

/** Praat server-side met de bridge thuis. Het geheim komt nooit in de browser. */
export async function bridge(
  method: string,
  path: string,
  query: URLSearchParams = new URLSearchParams(),
  body?: unknown,
): Promise<BridgeResult> {
  const env = getEnv();
  if (!env.bridgeUrl) {
    return { status: 503, data: apiError("bridge_offline", "BRIDGE_URL is niet ingesteld") };
  }
  if (env.bridgeUrl === "mock") {
    if (path === "art") return { status: 404, data: { error: "Geen hoes in mock" } };
    return mockBridge(method, path, query, (body ?? {}) as Record<string, unknown>);
  }
  if (!env.bridgeSecret) {
    return { status: 503, data: apiError("bridge_unauthorized", "BRIDGE_SECRET is niet ingesteld") };
  }

  const qs = query.toString();
  const url = `${env.bridgeUrl}/${path}${qs ? `?${qs}` : ""}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${env.bridgeSecret}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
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
