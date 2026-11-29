/**
 * Optimistic UI: een gebruiker sleept een slider, we tonen meteen de nieuwe waarde,
 * en negeren de (oude) waarde uit polling totdat de bridge de nieuwe waarde terugmeldt
 * of de override verloopt.
 */
export type Override = { value: unknown; until: number };
export type Overrides = Record<string, Override>;

export const OVERRIDE_MS = 5000;

export function setOverride(o: Overrides, key: string, value: unknown, now = Date.now()): Overrides {
  return { ...o, [key]: { value, until: now + OVERRIDE_MS } };
}

/** Geeft de waarde die we moeten tonen. Ruimt overrides op die bevestigd of verlopen zijn. */
export function resolve<T>(o: Overrides, key: string, serverValue: T, now = Date.now()): T {
  const ov = o[key];
  if (!ov || ov.until < now) return serverValue;
  return ov.value as T;
}

export function prune(o: Overrides, confirmed: Record<string, unknown>, now = Date.now()): Overrides {
  let changed = false;
  const next: Overrides = {};
  for (const [key, ov] of Object.entries(o)) {
    const expired = ov.until < now;
    const isConfirmed = key in confirmed && Object.is(confirmed[key], ov.value);
    if (expired || isConfirmed) {
      changed = true;
      continue;
    }
    next[key] = ov;
  }
  return changed ? next : o;
}
