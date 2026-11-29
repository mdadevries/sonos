import "server-only";

export type Env = {
  spotifyClientId: string;
  sessionSecret: string;
  allowedIds: Set<string>;
  appUrl: string | null;
  bridgeUrl: string | null; // null = geen bridge, "mock" = nep-bridge
  bridgeSecret: string | null;
};

export function parseAllowed(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(/[,\s]+/)
      .map((v) => v.trim())
      .map((v) => v.replace(/^spotify:user:/, ""))
      .filter(Boolean),
  );
}

export function getEnv(): Env {
  const spotifyClientId = process.env.SPOTIFY_CLIENT_ID ?? "";
  const sessionSecret = process.env.SESSION_SECRET ?? "";
  if (!spotifyClientId) throw new Error("SPOTIFY_CLIENT_ID ontbreekt (Vercel → Settings → Environment Variables)");
  if (sessionSecret.length < 32) throw new Error("SESSION_SECRET ontbreekt of is korter dan 32 tekens");
  const bridgeUrl = (process.env.BRIDGE_URL ?? "").trim().replace(/\/+$/, "");
  return {
    spotifyClientId,
    sessionSecret,
    allowedIds: parseAllowed(process.env.ALLOWED_SPOTIFY_IDS),
    appUrl: process.env.APP_URL ? process.env.APP_URL.replace(/\/+$/, "") : null,
    bridgeUrl: bridgeUrl || null,
    bridgeSecret: process.env.BRIDGE_SECRET || null,
  };
}
