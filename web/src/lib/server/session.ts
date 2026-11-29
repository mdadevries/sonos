import "server-only";

import { cookies } from "next/headers";

import { apiError } from "../errors";
import type { SessionUser } from "../types";
import { seal, unseal } from "./crypto";
import { getEnv } from "./env";

export const SESSION_COOKIE = "sonos_session";
export const OAUTH_COOKIE = "sonos_oauth";
const SESSION_MAX_AGE = 60 * 60 * 24 * 60; // 60 dagen; refresh token houdt het levend

export type Session = {
  userId: string;
  name: string;
  image: string | null;
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // ms
};

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

export async function readSession(): Promise<Session | null> {
  const env = getEnv();
  const store = await cookies();
  const session = await unseal<Session>(store.get(SESSION_COOKIE)?.value, env.sessionSecret);
  if (!session?.userId) return null;
  // De allowlist kan veranderd zijn sinds het inloggen.
  if (!env.allowedIds.has(session.userId)) return null;
  return session;
}

export async function writeSession(session: Session): Promise<void> {
  const env = getEnv();
  const store = await cookies();
  store.set(SESSION_COOKIE, await seal(session, env.sessionSecret, SESSION_MAX_AGE), {
    ...cookieOptions,
    maxAge: SESSION_MAX_AGE,
  });
}

export async function clearSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

export function toUser(s: Session): SessionUser {
  return { id: s.userId, name: s.name, image: s.image };
}

export type OAuthState = { verifier: string; state: string };

export async function writeOAuthState(data: OAuthState): Promise<void> {
  const env = getEnv();
  (await cookies()).set(OAUTH_COOKIE, await seal(data, env.sessionSecret, 600), { ...cookieOptions, maxAge: 600 });
}

export async function takeOAuthState(): Promise<OAuthState | null> {
  const env = getEnv();
  const store = await cookies();
  const data = await unseal<OAuthState>(store.get(OAUTH_COOKIE)?.value, env.sessionSecret);
  store.delete(OAUTH_COOKIE);
  return data;
}

/** Voor API-routes: geeft de sessie of een kant-en-klaar 401-antwoord. */
export async function requireSession(): Promise<Session | Response> {
  const session = await readSession();
  if (!session) return Response.json(apiError("not_logged_in"), { status: 401 });
  return session;
}
