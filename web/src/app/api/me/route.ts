import { requireSession, toUser } from "@/lib/server/session";

export async function GET() {
  const session = await requireSession();
  if (session instanceof Response) return session;
  return Response.json(toUser(session));
}
