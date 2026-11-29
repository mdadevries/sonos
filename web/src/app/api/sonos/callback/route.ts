import { cookies } from "next/headers";

import { CLOUD_API } from "@/lib/sonos-cloud";
import { unseal } from "@/lib/server/crypto";
import { getEnv } from "@/lib/server/env";
import { appOrigin } from "@/lib/server/origin";
import { exchangeSonosCode, sonosConfig } from "@/lib/server/sonos-auth";
import { readSession } from "@/lib/server/session";

function page(title: string, body: string, status = 200) {
  const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;max-width:38rem;margin:3rem auto;padding:0 1.25rem;line-height:1.5}
code{display:block;word-break:break-all;background:#f3f3f1;padding:.75rem;border-radius:.6rem;user-select:all;margin:.4rem 0 1rem}
@media(prefers-color-scheme:dark){body{background:#0e0e0e;color:#f2f2ef}code{background:#1d1d1b}}a{color:#e2531f}</style></head><body>${body}</body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function GET(request: Request) {
  const session = await readSession();
  if (!session) return page("Niet ingelogd", "<p>Log eerst in op de app.</p>", 401);
  const cfg = sonosConfig();
  if (!cfg) return page("Niet ingesteld", "<p>SONOS_CLIENT_ID en SONOS_CLIENT_SECRET ontbreken in Vercel.</p>", 400);

  const url = new URL(request.url);
  const store = await cookies();
  const saved = await unseal<{ state: string }>(store.get("sonos_link")?.value, getEnv().sessionSecret);
  store.delete("sonos_link");
  const code = url.searchParams.get("code");
  if (!code || !saved || saved.state !== url.searchParams.get("state")) {
    return page("Verlopen", `<p>Deze koppelpoging is verlopen. <a href="/api/sonos/connect">Probeer opnieuw</a>.</p>`, 400);
  }

  try {
    const tokens = await exchangeSonosCode(cfg, code, `${appOrigin(request)}/api/sonos/callback`);
    const hh = await fetch(`${CLOUD_API}/households`, {
      headers: { Authorization: `Bearer ${tokens.access_token}`, "X-Sonos-Api-Key": cfg.clientId },
      cache: "no-store",
    }).then((r) => r.json() as Promise<{ households?: { id: string; name?: string }[] }>);
    const households = hh.households ?? [];
    return page(
      "Sonos gekoppeld",
      `<h1>Bijna klaar</h1>
<p>Zet deze waarden in Vercel → Settings → Environment Variables en klik daarna op <b>Redeploy</b>. Deel ze met niemand.</p>
<p><b>SONOS_REFRESH_TOKEN</b></p><code>${esc(tokens.refresh_token ?? "(geen refresh token ontvangen)")}</code>
${households.length ? `<p><b>SONOS_HOUSEHOLD_ID</b> (optioneel${households.length > 1 ? `, je hebt ${households.length} huishoudens, kies het juiste` : ""})</p>${households.map((h) => `<code>${esc(h.id)}</code>`).join("")}` : "<p>Geen Sonos-huishouden gevonden op dit account. Log in met het account waarmee de speakers zijn ingesteld.</p>"}
<p><a href="/">Terug naar de app</a></p>`,
    );
  } catch (e) {
    return page("Mislukt", `<p>Koppelen mislukte: ${esc(e instanceof Error ? e.message : String(e))}</p><p><a href="/api/sonos/connect">Opnieuw</a></p>`, 502);
  }
}
