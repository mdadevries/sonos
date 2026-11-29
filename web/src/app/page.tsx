import { redirect } from "next/navigation";
import { connection } from "next/server";

import { App } from "@/components/App";
import { readSession, toUser } from "@/lib/server/session";

import { ConfigError } from "./config-error";

export default async function Home() {
  await connection(); // altijd per verzoek renderen (cookies + env)
  let session;
  try {
    session = await readSession();
  } catch (e) {
    return <ConfigError message={e instanceof Error ? e.message : String(e)} />;
  }
  if (!session) redirect("/login");
  return <App user={toUser(session)} />;
}
