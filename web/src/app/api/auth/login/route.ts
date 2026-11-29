import { codeChallenge, randomString } from "@/lib/server/crypto";
import { getEnv } from "@/lib/server/env";
import { redirect, redirectUri } from "@/lib/server/origin";
import { writeOAuthState } from "@/lib/server/session";
import { SPOTIFY_SCOPES } from "@/lib/server/spotify";

export async function GET(request: Request) {
  const env = getEnv();
  const verifier = randomString(48);
  const state = randomString(16);
  await writeOAuthState({ verifier, state });

  const params = new URLSearchParams({
    response_type: "code",
    client_id: env.spotifyClientId,
    scope: SPOTIFY_SCOPES,
    redirect_uri: redirectUri(request),
    state,
    code_challenge_method: "S256",
    code_challenge: await codeChallenge(verifier),
  });
  return redirect(`https://accounts.spotify.com/authorize?${params}`);
}
