import { cookies } from "next/headers";

import { randomString, seal } from "@/lib/server/crypto";
import { getEnv } from "@/lib/server/env";
import { appOrigin, redirect } from "@/lib/server/origin";
import { SONOS_AUTH_URL, sonosConfig } from "@/lib/server/sonos-auth";
import { readSession } from "@/lib/server/session";

/** Eenmalig: koppel het Sonos-account van het huis aan de app. */
export async function GET(request: Request) {
  // Zit je op een ander adres (bv. de link van één deploy)? Eerst naar het vaste adres,
  // anders klopt de redirect-URI niet en raakt de login-cookie kwijt.
  const canonical = new URL(appOrigin(request));
  const sameHost = (request.headers.get("x-forwarded-host") ?? new URL(request.url).host) === canonical.host;
  if (!sameHost) return redirect(`${canonical.origin}/api/sonos/connect`);
  const session = await readSession();
  if (!session) return redirect(`${appOrigin(request)}/login`);
  const cfg = sonosConfig();
  if (!cfg) {
    return new Response("Zet eerst SONOS_CLIENT_ID en SONOS_CLIENT_SECRET in Vercel (zie README) en deploy opnieuw.", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const state = randomString(16);
  (await cookies()).set("sonos_link", await seal({ state }, getEnv().sessionSecret, 600), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: "code",
    state,
    scope: "playback-control-all",
    redirect_uri: `${appOrigin(request)}/api/sonos/callback`,
  });
  return redirect(`${SONOS_AUTH_URL}?${params}`);
}
