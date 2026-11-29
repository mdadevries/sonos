import { getEnv } from "@/lib/server/env";
import { appOrigin, redirect, redirectUri } from "@/lib/server/origin";
import { takeOAuthState, writeSession } from "@/lib/server/session";
import { exchangeCode, fetchMe } from "@/lib/server/spotify";

function back(request: Request, error?: string) {
  const target = new URL(error ? "/login" : "/", appOrigin(request));
  if (error) target.searchParams.set("fout", error);
  return redirect(target.toString());
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const spotifyError = url.searchParams.get("error");
  const saved = await takeOAuthState();

  if (spotifyError) return back(request, spotifyError === "access_denied" ? "geweigerd" : "spotify");
  if (!code || !state || !saved || saved.state !== state) return back(request, "verlopen");

  try {
    const tokens = await exchangeCode(code, saved.verifier, redirectUri(request));
    const me = await fetchMe(tokens.access_token);
    if (!getEnv().allowedIds.has(me.id)) {
      console.warn(`Login geweigerd voor Spotify-ID ${me.id} (niet in ALLOWED_SPOTIFY_IDS)`);
      const target = new URL("/login", appOrigin(request));
      target.searchParams.set("fout", "niet-toegestaan");
      target.searchParams.set("id", me.id);
      return redirect(target.toString());
    }
    await writeSession({
      userId: me.id,
      name: me.display_name || me.id,
      image: me.images?.[0]?.url ?? null,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? "",
      expiresAt: Date.now() + tokens.expires_in * 1000,
    });
    return back(request);
  } catch (e) {
    console.error("Spotify-login mislukt:", e);
    const msg = e instanceof Error ? e.message : "";
    return back(request, msg.includes("403") || msg.includes("User not registered") ? "geen-gebruiker" : "spotify");
  }
}
