# Thuis: Sonos-bediening (S1) met Spotify

Eén app voor telefoon en laptop om de Sonos-speakers in huis te bedienen: kamers, groepen, volume, stereopaar, EQ, wachtrij, Spotify, radio, slaaptimer en wekkers.

```
Telefoon/laptop ──> Vercel (Next.js, /web) ─┬─> bridge thuis op je MacBook (/bridge)  → alle functies
                                            ├─> Sonos-cloud (als de bridge uit staat) → basisfuncties
                                            └─> Spotify Web API (zoeken, playlists, Spotify Connect)
```

Er hoeft thuis niks te draaien: de app werkt altijd via de **Sonos-cloud**. Staat je MacBook aan, dan schakelt de app vanzelf naar de **bridge** en krijg je alles.

## Wat kan wanneer

| Functie | Sonos-cloud (altijd) | + bridge (MacBook aan) |
|---|---|---|
| Kamers, groepen maken/losmaken, "alles samen" | ✅ | ✅ |
| Volume per speaker en groep, mute | ✅ | ✅ |
| Play/pauze, vorige/volgende, seek, shuffle, repeat, nu spelend | ✅ | ✅ |
| Sonos-favorieten en Sonos-playlists afspelen | ✅ | ✅ |
| Spotify zoeken, playlists, recent; afspelen op telefoon/laptop | ✅ | ✅ |
| **Spotify zoeken en direct afspelen op Sonos** | ❌ | ✅ |
| Wachtrij bekijken/aanpassen, radio zoeken | ❌ | ✅ |
| Bas/hoog/loudness, stereopaar, slaaptimer, wekkers | ❌ | ✅ |
| Wifi wisselen, firmware, speakers toevoegen | ❌ S1-app | ❌ S1-app |

Waarom Spotify op Sonos alleen met de bridge kan: Spotify blokkeert Sonos-speakers in de Web API ("restricted device"), en de Sonos-cloud kan geen losse Spotify-nummers starten. De bridge zet ze rechtstreeks in de Sonos-wachtrij. Tip: zet je favoriete playlists als Sonos-favoriet in de S1-app, dan kun je die ook zonder bridge starten.

---

## Wat jij moet doen (in deze volgorde)

### 1. Spotify Developer Dashboard (±5 min)

1. <https://developer.spotify.com/dashboard> → log in met **jouw** account (moet Premium hebben).
2. **Create app**, naam `Thuis`, vink **Web API** aan.
3. Redirect URI's: `http://127.0.0.1:3000/api/auth/callback` en `https://JOUW-APP.vercel.app/api/auth/callback` (die tweede na stap 3).
4. **User Management**: voeg je 3 huisgenoten toe (naam + e-mail van hun Spotify-account). Max 5 gebruikers.
5. Kopieer de **Client ID**.

### 2. Sonos Developer (±5 min)

1. <https://developer.sonos.com> → maak een gratis account → **New control integration** (naam `Thuis`).
2. Maak een **key** aan en kopieer **Key** en **Secret**.
3. Redirect URL: `https://JOUW-APP.vercel.app/api/sonos/callback` (na stap 3 invullen of aanpassen).

### 3. Vercel (±5 min)

1. <https://vercel.com/new> → importeer `mdadevries/Sonos` → **Root Directory: `web`**.
2. Environment Variables:

| Naam | Waarde |
|---|---|
| `SPOTIFY_CLIENT_ID` | uit stap 1 |
| `SESSION_SECRET` | willekeurig, min. 32 tekens: `openssl rand -hex 32` |
| `ALLOWED_SPOTIFY_IDS` | Spotify-ID's, komma-gescheiden. Niet bekend? Laat iemand inloggen, de loginpagina toont dan zijn ID. |
| `SONOS_CLIENT_ID` | Key uit stap 2 |
| `SONOS_CLIENT_SECRET` | Secret uit stap 2 |
| `SONOS_REFRESH_TOKEN` | krijg je in stap 3.4 |
| `SONOS_HOUSEHOLD_ID` | optioneel, krijg je in stap 3.4 |
| `BRIDGE_URL` | optioneel, uit stap 4 |
| `BRIDGE_SECRET` | optioneel, uit stap 4 |

3. **Deploy**. Zet de Vercel-URL in Spotify (1.3) en Sonos (2.3).
4. Open de app → **Meer → Sonos koppelen** → log in met het Sonos-account waarmee de speakers zijn ingesteld. Je krijgt een `SONOS_REFRESH_TOKEN` te zien: zet die in Vercel en klik **Redeploy**. Eenmalig, geldt voor het hele huis.

Vanaf nu deployt Vercel automatisch bij elke push naar `main`.

### 4. Optioneel: MacBook als bridge (alle functies)

In Terminal:

```bash
git clone https://github.com/mdadevries/Sonos.git ~/Sonos
cd ~/Sonos/bridge/mac && ./install.sh
```

Het script installeert alles, zorgt dat de bridge **vanzelf start als je inlogt**, en zet hem online via Tailscale Funnel (gratis vaste https-URL, geen domein nodig). Heb je Tailscale nog niet: installeer de app via <https://tailscale.com/download/mac>, log in, en draai het script nog een keer. Het print `BRIDGE_URL` en `BRIDGE_SECRET`: zet die in Vercel en redeploy.

- Klap je de MacBook dicht of ben je niet thuis, dan valt de app vanzelf terug op de Sonos-cloud. Gaat hij weer open, dan zijn binnen ±30 seconden alle functies terug.
- macOS vraagt mogelijk om toegang tot het **lokale netwerk** voor Python: sta dat toe (Systeeminstellingen → Privacy en beveiliging → Lokaal netwerk).
- Weghalen: `./uninstall.sh`.
- Liever een Raspberry Pi die altijd aan staat? `cd bridge && ./setup.sh` (Docker), zie `bridge/docker-compose.yml`. Cloudflare Tunnel kan daar ook, als je een eigen domein hebt.

Beveiliging: alleen `/health` is zonder geheim bereikbaar. De rest vraagt `BRIDGE_SECRET`, heeft rate limiting en blokkeert IP's na 10 foute pogingen. Geheimen staan alleen op de Vercel-server, nooit in de browser.

### 5. Eenmalig in de Sonos S1-app

- Spotify moet gekoppeld zijn aan Sonos (S1-app → Instellingen → Diensten), anders kan de bridge geen Spotify afspelen.
- Alleen bij nieuwe router of wifi: [speakers op het nieuwe wifi zetten](https://support.sonos.com/en/article/connect-sonos-to-a-new-router-or-wi-fi-network).

Klaar. Op de telefoon: open de site → deelmenu → **Zet op beginscherm** (iPhone) of **App installeren** (Android).

---

## Debuggen (stuur de uitvoer naar mij terug)

Op de MacBook (of Pi), in `Sonos/bridge`:

```bash
tail -n 80 ~/Library/Logs/thuis-bridge.log        # Pi: docker logs --tail 80 sonos-bridge
curl -s http://127.0.0.1:8787/health
curl -s -H "Authorization: Bearer $(grep ^BRIDGE_SECRET= .env | cut -d= -f2)" http://127.0.0.1:8787/state | head -c 1500
tailscale funnel status
curl -s https://JOUW-TUNNEL-URL/health
```

Spotify speelt niet op Sonos? Test de koppeling direct (Mac: `.venv/bin/python -c ...` in `bridge`):

```bash
docker exec sonos-bridge python -c "import soco;from soco.plugins.sharelink import ShareLinkPlugin as S;s=next(iter(soco.discover()));c=s.group.coordinator;c.clear_queue();print(S(c).add_share_link_to_queue('spotify:track:4uLU6hMCjMI75M1A2tKUQC'));c.play_from_queue(0)"
```

Sonos-cloud doet niks? Check in de app **Meer → Verbinding met de speakers** en Vercel → **Logs** (zoek op "Sonos").

Web-app: Vercel → je project → **Logs**. In de app staat bij een fout ook de technische melding (grijs) onder de Nederlandse uitleg.

---

## Lokaal ontwikkelen

```bash
cd web && cp .env.example .env.local    # BRIDGE_URL=mock (alles) of mock-cloud (cloud-modus testen)
npm install && npm run dev               # http://127.0.0.1:3000
npm test && npm run lint && npm run typecheck

cd ../bridge && pip install -r requirements-dev.txt
pytest -q && ruff check .
BRIDGE_SECRET=$(openssl rand -hex 32) BRIDGE_MOCK=1 python -m app.main   # bridge met nep-speakers
```

## Structuur

```
web/      Next.js (App Router) + TypeScript + Tailwind, draait op Vercel
  src/app/api/auth/*        Spotify-login (Authorization Code + PKCE), versleutelde cookie
  src/app/api/spotify/*     server-side proxy naar Spotify (alleen toegestane paden)
  src/app/api/bridge/*      server-side proxy naar de bridge (geheim blijft op de server)
  src/lib/mock-bridge.ts    nep-bridge voor BRIDGE_URL=mock en tests
  src/components/*          UI: kamers, speler, wachtrij, zoeken, bibliotheek, meer
  src/lib/sonos-cloud.ts    Sonos-cloud: vertaalt dezelfde opdrachten naar de Sonos Control API
  src/lib/server/bridge.ts  kiest per verzoek: bridge → Sonos-cloud → offline
bridge/   Python + SoCo + FastAPI, draait thuis
  mac/install.sh            MacBook als bridge met autostart + Tailscale Funnel
  app/service.py            alle Sonos-logica
  app/fake.py               nep-speakers voor tests en BRIDGE_MOCK=1
.github/workflows/          CI (lint, typecheck, tests, build) en Docker-image naar ghcr.io
```

## Bekende beperkingen

- Spotify developer mode: max 5 gebruikers, eigenaar moet Premium hebben, zoeken max 10 resultaten per soort.
- Nummers van playlists zie je alleen voor je eigen of gezamenlijke playlists; andere playlists kun je wel in z'n geheel afspelen.
- Populaire nummers per artiest bestaan niet meer in de Spotify-API; artiestenpagina toont albums en singles.
- Speelt een kamer via Spotify Connect (gestart vanuit de Spotify-app), dan beheert Spotify die wachtrij. Afspelen via deze app gebruikt de Sonos-wachtrij, en die kun je wel aanpassen.
