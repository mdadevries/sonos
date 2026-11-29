import { redirect } from "next/navigation";
import { connection } from "next/server";

import { readSession } from "@/lib/server/session";

import { ConfigError } from "../config-error";

const ERRORS: Record<string, string> = {
  geweigerd: "Je hebt de koppeling met Spotify geannuleerd.",
  verlopen: "Je sessie is verlopen. Log opnieuw in.",
  spotify: "Spotify gaf een foutmelding. Probeer het opnieuw.",
  "niet-toegestaan": "Dit Spotify-account heeft geen toegang tot deze app.",
  "geen-gebruiker": "Je Spotify-account staat nog niet bij de gebruikers in het Spotify Developer Dashboard. Vraag Max om je toe te voegen.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ fout?: string; id?: string }> }) {
  await connection();
  try {
    if (await readSession()) redirect("/");
  } catch (e) {
    if (e instanceof Error && e.message.includes("ontbreekt")) return <ConfigError message={e.message} />;
    throw e;
  }
  const { fout, id } = await searchParams;
  const error = fout ? (ERRORS[fout] ?? ERRORS.spotify) : null;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
      <p className="text-3xl font-bold tracking-tight">
        Thuis<span className="text-accent">.</span>
      </p>
      <p className="mt-2 text-muted">Muziek in huis. Alle kamers, één app.</p>
      {error && (
        <div role="alert" className="mt-6 rounded-2xl bg-accent-soft p-4 text-sm">
          <p>{error}</p>
          {fout === "niet-toegestaan" && id && (
            <p className="mt-2 text-muted">
              Stuur Max je Spotify-ID: <code className="select-all font-mono text-fg">{id}</code>
            </p>
          )}
        </div>
      )}
      <a
        href="/api/auth/login"
        className="mt-8 inline-flex min-h-12 items-center justify-center rounded-full bg-accent px-6 font-semibold text-accent-fg transition hover:opacity-90"
      >
        Inloggen met Spotify
      </a>
      <p className="mt-4 text-xs text-muted">Alleen voor de bewoners. Voor afspelen via Spotify heb je Premium nodig.</p>
    </main>
  );
}
