"use client";

import { useCallback, useSyncExternalStore } from "react";

/** Vastgezette playlists/albums. Staan op dit apparaat (geen database nodig). */
export type Pin = {
  uri: string;
  id: string;
  kind: "playlist" | "album";
  name: string;
  image: string | null;
  subtitle?: string;
};

const KEY = "thuis.pins.v1";
const MAX = 24;
const EMPTY: Pin[] = [];
const listeners = new Set<() => void>();
let cacheRaw: string | null = null;
let cache: Pin[] = EMPTY;

function read(): Pin[] {
  let raw = "[]";
  try {
    raw = localStorage.getItem(KEY) ?? "[]";
  } catch {
    return cache;
  }
  if (raw !== cacheRaw) {
    cacheRaw = raw;
    try {
      const parsed = JSON.parse(raw);
      cache = Array.isArray(parsed) ? parsed.filter((p) => p && typeof p.uri === "string") : EMPTY;
    } catch {
      cache = EMPTY;
    }
  }
  return cache;
}

function write(pins: Pin[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(pins.slice(0, MAX)));
  } catch {
    /* privémodus: dan alleen voor deze sessie */
  }
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => e.key === KEY && cb();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function togglePin(pins: Pin[], pin: Pin): Pin[] {
  return pins.some((p) => p.uri === pin.uri) ? pins.filter((p) => p.uri !== pin.uri) : [pin, ...pins].slice(0, MAX);
}

export function usePins() {
  const pins = useSyncExternalStore(subscribe, read, () => EMPTY);
  const isPinned = useCallback((uri: string) => pins.some((p) => p.uri === uri), [pins]);
  const toggle = useCallback((pin: Pin) => write(togglePin(read(), pin)), []);
  return { pins, isPinned, toggle };
}
