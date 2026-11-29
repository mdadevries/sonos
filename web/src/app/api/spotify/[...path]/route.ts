import { apiError } from "@/lib/errors";
import { isAllowed, SPOTIFY_RULES } from "@/lib/routes";
import { sameOrigin } from "@/lib/server/origin";
import { requireSession } from "@/lib/server/session";
import { spotify } from "@/lib/server/spotify";

type Ctx = { params: Promise<{ path: string[] }> };

async function handle(request: Request, ctx: Ctx) {
  if (!sameOrigin(request)) return Response.json(apiError("bad_request", "Andere herkomst"), { status: 403 });
  const session = await requireSession();
  if (session instanceof Response) return session;

  const { path } = await ctx.params;
  const joined = path.join("/");
  if (!isAllowed(SPOTIFY_RULES, request.method, joined)) {
    return Response.json(apiError("bad_request", `Pad niet toegestaan: ${request.method} ${joined}`), { status: 403 });
  }
  const search = new URL(request.url).search;
  const body = request.method === "GET" ? undefined : await request.text();
  const result = await spotify(session, `/${joined}${search}`, {
    method: request.method,
    body: body || undefined,
  });
  return Response.json(result.data, { status: result.status });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
