import "server-only";

import { getEnv } from "./env";

/** De publieke URL van de app (voor de Spotify redirect-URI). */
export function appOrigin(request: Request): string {
  const env = getEnv();
  if (env.appUrl) return env.appUrl;
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") ?? url.host;
  const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

export function redirectUri(request: Request): string {
  return `${appOrigin(request)}/api/auth/callback`;
}

/** 302 met muteerbare headers, zodat Next de cookies kan toevoegen. */
export function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
}

/** Extra CSRF-check bovenop SameSite=Lax: schrijfacties alleen vanaf onze eigen site. */
export function sameOrigin(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD") return true;
  const origin = request.headers.get("origin");
  if (!origin) return true; // geen browser of same-origin navigatie
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
