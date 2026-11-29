import { apiError } from "@/lib/errors";
import { BRIDGE_RULES, isAllowed } from "@/lib/routes";
import { bridge } from "@/lib/server/bridge";
import { sameOrigin } from "@/lib/server/origin";
import { type Session, requireSession } from "@/lib/server/session";
import { spotify } from "@/lib/server/spotify";
import type { BridgeState } from "@/lib/types";

type Ctx = { params: Promise<{ path: string[] }> };

// Hoezen via Spotify: Sonos geeft vaak alleen een http-adres binnen het thuisnetwerk.
const g = globalThis as unknown as { __spotifyArt?: Map<string, string | null> };
const artCache = (g.__spotifyArt ??= new Map());

async function enrichArt(state: BridgeState, session: Session): Promise<BridgeState> {
  const missing = new Set<string>();
  for (const grp of state.groups) {
    const t = grp.playback.track;
    if (t?.spotifyUri?.startsWith("spotify:track:") && !t.art?.startsWith("https://") && !artCache.has(t.spotifyUri)) {
      missing.add(t.spotifyUri);
    }
  }
  await Promise.all(
    [...missing].slice(0, 6).map(async (uri) => {
      const res = await spotify(session, `/tracks/${uri.split(":")[2]}`);
      const images = (res.data as { album?: { images?: { url: string; width: number }[] } }).album?.images ?? [];
      const img = [...images].sort((a, b) => a.width - b.width).find((i) => i.width >= 300) ?? images[0];
      if (artCache.size > 500) artCache.clear();
      artCache.set(uri, res.status === 200 ? (img?.url ?? null) : null);
    }),
  );
  return {
    ...state,
    groups: state.groups.map((grp) => {
      const t = grp.playback.track;
      const art = t?.spotifyUri ? artCache.get(t.spotifyUri) : null;
      if (!t || !art || t.art?.startsWith("https://")) return grp;
      return { ...grp, playback: { ...grp.playback, track: { ...t, art } } };
    }),
  };
}

async function handle(request: Request, ctx: Ctx) {
  if (!sameOrigin(request)) return Response.json(apiError("bad_request", "Andere herkomst"), { status: 403 });
  const session = await requireSession();
  if (session instanceof Response) return session;

  const { path } = await ctx.params;
  const joined = path.join("/");
  if (!isAllowed(BRIDGE_RULES, request.method, joined)) {
    return Response.json(apiError("bad_request", `Pad niet toegestaan: ${request.method} ${joined}`), { status: 403 });
  }

  let body: unknown;
  if (request.method !== "GET" && request.method !== "DELETE") {
    const text = await request.text();
    if (text.length > 16_000) return Response.json(apiError("bad_request", "Te groot"), { status: 413 });
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      return Response.json(apiError("bad_request", "Geen geldige JSON"), { status: 400 });
    }
  }

  const query = new URL(request.url).searchParams;
  const result = await bridge(request.method, joined, query, body);
  if (result.raw) {
    return new Response(result.raw, {
      headers: {
        "Content-Type": result.contentType || "image/jpeg",
        "Cache-Control": "private, max-age=86400",
      },
    });
  }
  if ((joined === "state" || joined === "rediscover") && result.status === 200) {
    try {
      return Response.json(await enrichArt(result.data as BridgeState, session));
    } catch {
      /* hoezen zijn bijzaak */
    }
  }
  return Response.json(result.data, { status: result.status });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
