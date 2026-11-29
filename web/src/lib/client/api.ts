"use client";

import { MESSAGES } from "../errors";
import type { ApiError, ErrorCode } from "../types";

export class ApiFail extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: ErrorCode,
    public detail?: string,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(url, {
      ...rest,
      headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...(rest.headers ?? {}) },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      cache: "no-store",
    });
  } catch {
    throw new ApiFail("Geen internetverbinding.", 0);
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data ?? {}) as Partial<ApiError>;
    const code = err.code;
    const message = err.error || (code ? MESSAGES[code] : `Er ging iets mis (${res.status}).`);
    if (res.status === 401 && (code === "not_logged_in" || code === "token_expired")) {
      // sessie weg: terug naar login
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- volledige reload is hier juist de bedoeling
      if (typeof window !== "undefined") window.location.href = "/login?fout=verlopen";
    }
    throw new ApiFail(message, res.status, code, err.detail);
  }
  return data as T;
}

export const bridgeApi = {
  get: <T>(path: string) => api<T>(`/api/bridge/${path}`),
  post: <T = unknown>(path: string, json: unknown = {}) => api<T>(`/api/bridge/${path}`, { method: "POST", json }),
  put: <T = unknown>(path: string, json: unknown) => api<T>(`/api/bridge/${path}`, { method: "PUT", json }),
  del: <T = unknown>(path: string) => api<T>(`/api/bridge/${path}`, { method: "DELETE" }),
};

export const spotifyApi = {
  get: <T>(path: string) => api<T>(`/api/spotify/${path}`),
  put: <T = unknown>(path: string, json?: unknown) => api<T>(`/api/spotify/${path}`, { method: "PUT", json }),
  post: <T = unknown>(path: string, json?: unknown) => api<T>(`/api/spotify/${path}`, { method: "POST", json }),
};
