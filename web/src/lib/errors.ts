import type { ApiError, ErrorCode } from "./types";

export const MESSAGES: Record<ErrorCode, string> = {
  not_logged_in: "Je bent uitgelogd. Log opnieuw in met Spotify.",
  not_allowed: "Dit Spotify-account staat niet op de lijst. Vraag Max om je toe te voegen.",
  token_expired: "Je Spotify-sessie is verlopen. Log even opnieuw in.",
  premium_required: "Afspelen via Spotify kan alleen met Spotify Premium.",
  no_active_device:
    "Er is geen actief Spotify-apparaat. Open Spotify op je telefoon of laptop, of kies een Sonos-kamer.",
  restricted_device: "Dit apparaat laat zich niet via Spotify besturen. Kies de kamer onder Sonos.",
  rate_limited: "Even rustig aan, Spotify krijgt te veel verzoeken. Probeer het zo opnieuw.",
  bridge_offline:
    "De Sonos-bridge thuis is niet bereikbaar. Spotify werkt nog, groepen en volume per speaker tijdelijk niet.",
  bridge_unauthorized: "De bridge weigert de verbinding. Check of BRIDGE_SECRET in Vercel en thuis gelijk is.",
  bridge_error: "Sonos reageerde niet op de opdracht. Probeer het opnieuw.",
  spotify_error: "Spotify gaf een foutmelding. Probeer het opnieuw.",
  bad_request: "Dat ging niet goed. Probeer het opnieuw.",
  needs_bridge: "Dit kan alleen als de bridge thuis aan staat (bijv. je MacBook). Via de Sonos-cloud gaat dit niet.",
  sonos_not_connected: "De Sonos-cloud is nog niet gekoppeld. Ga naar Meer → Sonos koppelen.",
  not_allowed_now: "Spotify staat dit nu niet toe (bijvoorbeeld terugspoelen bij een advertentie of het begin van de lijst).",
};

export function apiError(code: ErrorCode, detail?: string, message?: string): ApiError {
  return { error: message ?? MESSAGES[code], code, ...(detail ? { detail } : {}) };
}

/** Vertaal een Spotify-foutantwoord naar een vriendelijke code. */
export function spotifyErrorCode(status: number, body: unknown): ErrorCode {
  const err = (body as { error?: { reason?: string; message?: string } } | null)?.error;
  const reason = err?.reason ?? "";
  const message = (err?.message ?? "").toLowerCase();
  if (status === 401) return "token_expired";
  if (status === 429) return "rate_limited";
  if (reason === "PREMIUM_REQUIRED" || message.includes("premium")) return "premium_required";
  if (reason === "NO_ACTIVE_DEVICE" || (status === 404 && message.includes("device"))) return "no_active_device";
  if (message.includes("restricted device") || message.includes("device is restricted")) return "restricted_device";
  if (message.includes("restriction violated")) return "not_allowed_now";
  if (status === 400) return "bad_request";
  return "spotify_error";
}
