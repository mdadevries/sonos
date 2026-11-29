import { sonosConfig } from "@/lib/server/sonos-auth";
import { requireSession } from "@/lib/server/session";

export async function GET() {
  const session = await requireSession();
  if (session instanceof Response) return session;
  const cfg = sonosConfig();
  return Response.json({ configured: !!cfg, connected: !!cfg?.refreshToken, bridgeConfigured: !!process.env.BRIDGE_URL });
}
