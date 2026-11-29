export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "–:––";
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = s.toString().padStart(2, "0");
  return h > 0 ? `${h}:${m.toString().padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export function formatSleep(seconds: number | null | undefined): string | null {
  if (!seconds || seconds <= 0) return null;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} u ${m} min` : `${h} uur`;
}

const DAY_NAMES = ["zo", "ma", "di", "wo", "do", "vr", "za"];

export function formatRecurrence(rec: string): string {
  switch (rec) {
    case "DAILY":
      return "Elke dag";
    case "WEEKDAYS":
      return "Werkdagen";
    case "WEEKENDS":
      return "Weekend";
    case "ONCE":
      return "Eenmalig";
  }
  const match = /^ON_([0-6]+)$/.exec(rec);
  if (!match) return rec;
  return [...new Set(match[1].split("").map(Number))]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map((d) => DAY_NAMES[d])
    .join(", ");
}

/** Kies de kleinste afbeelding die minstens `min` pixels breed is. */
export function pickImage(
  images: { url: string; width: number | null }[] | null | undefined,
  min = 160,
): string | null {
  if (!images || images.length === 0) return null;
  const sorted = [...images].sort((a, b) => (a.width ?? 9999) - (b.width ?? 9999));
  return (sorted.find((i) => (i.width ?? 9999) >= min) ?? sorted[sorted.length - 1]).url;
}

/** Sonos-albumhoezen zijn http op het LAN; die halen we via de bridge-proxy op. */
export function artUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("https://")) return url;
  if (url.startsWith("http://")) return `/api/bridge/art?u=${encodeURIComponent(url)}`;
  return null;
}

export function artistNames(artists: { name: string }[] | undefined): string {
  return (artists ?? []).map((a) => a.name).join(", ");
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
