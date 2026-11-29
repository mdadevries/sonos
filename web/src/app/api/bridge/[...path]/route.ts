import { apiError } from "@/lib/errors";
import { BRIDGE_RULES, isAllowed } from "@/lib/routes";
import { bridge } from "@/lib/server/bridge";
import { sameOrigin } from "@/lib/server/origin";
import { requireSession } from "@/lib/server/session";

type Ctx = { params: Promise<{ path: string[] }> };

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
  return Response.json(result.data, { status: result.status });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
