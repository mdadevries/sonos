# Thuis: Sonos-bediening (S1) met Spotify

Eén app voor telefoon en laptop om de Sonos-speakers in huis te bedienen: kamers, groepen, volume, stereopaar, EQ, wachtrij, Spotify, radio, slaaptimer en wekkers.

```
Telefoon/laptop ──> Vercel (Next.js, /web) ──https + geheim──> tunnel ──> bridge thuis (/bridge, SoCo) ──UPnP──> speakers
                          └──────────────> Spotify Web API (zoeken, playlists, Spotify Connect)
```

## Wat kan wel en niet

| Functie | Kan | Via |
|---|---|---|
| Zoeken, playlists, recent, opgeslagen nummers | ✅ (max 10 zoekresultaten per soort) | Spotify API |
| Spotify afspelen op telefoon/laptop/webplayer | ✅ | Spotify Connect |
| Spotify afspelen **op Sonos** | ✅ | Bridge zet het in de Sonos-wachtrij |
| Play/pauze, vorige/volgende, seek, shuffle, repeat | ✅ | Bridge |
| Wachtrij bekijken, verplaatsen, verwijderen | ✅ op Sonos · alleen bekijken op Spotify Connect | Bridge / Spotify |
| Volume per speaker en groep, mute, groepen, "alles samen", stereopaar | ✅ | Bridge |
| Bas, hoog, loudness, nachtmodus (alleen soundbars) | ✅ | Bridge |
| Sleeptimer, wekkers, Sonos-favorieten, TuneIn-radio | ✅ | Bridge |
| Wifi wisselen, firmware, speakers toevoegen, Spotify koppelen aan Sonos | ❌ | S1-app (eenmalig) |

Waarom via de bridge en niet via Spotify Connect: Spotify markeert Sonos-speakers als "restricted device", dus de Spotify Web API kan ze niet besturen. Ligt de bridge eruit, dan blijft Spotify gewoon werken op telefoons en laptops.

---

## Wat jij moet doen (in deze volgorde)

### 1. Spotify Developer Dashboard (±5 min)

1. Ga naar <https://developer.spotify.com/dashboard> en log in met **jouw** account. Dat account moet Spotify Premium hebben, anders werkt de app niet.
2. **Create app**. Naam: `Thuis`. Vink **Web API** aan.
3. Redirect URI's (allebei toevoegen):
   - `http://127.0.0.1:3000/api/auth/callback` (lokaal; Spotify accepteert `localhost` niet, gebruik `127.0.0.1`)
   - `https://JOUW-APP.vercel.app/api/auth/callback` (vul dit in na stap 2)
4. **Settings → User Management**: voeg je 3 huisgenoten toe met naam en het e-mailadres van hun Spotify-account. In developer mode mogen er max 5 gebruikers in.
5. Kopieer de **Client ID**. Een client secret is niet nodig.

### 2. Vercel (±5 min)

1. <https://vercel.com/new> → importeer `mdadevries/Sonos`.
2. **Root Directory: `web`**. Dit is belangrijk.
3. Environment Variables:

| Naam | Waarde |
|---|---|
| `SPOTIFY_CLIENT_ID` | Client ID uit stap 1 |
| `SESSION_SECRET` | willekeurig, min. 32 tekens: `openssl rand -hex 32` |
| `ALLOWED_SPOTIFY_IDS` | Spotify-ID's, komma-gescheiden. Weet je ze niet? Laat leeg/alleen die van jou, laat iemand inloggen, dan toont de loginpagina zijn ID. |
| `BRIDGE_URL` | URL van je tunnel uit stap 3, bv. `https://pi.jouw-tailnet.ts.net`. Tot die tijd: `mock` (nep-speakers om de app te proberen). |
| `BRIDGE_SECRET` | wordt geprint door `./setup.sh` in stap 3 |
| `APP_URL` | optioneel: `https://JOUW-APP.vercel.app` |

4. **Deploy**. Zet daarna de Vercel-URL als redirect URI in Spotify (stap 1.3).
5. Vanaf nu deployt Vercel automatisch bij elke push naar `main`.

Je Spotify-ID vind je ook in de app via Meer → Account.

### 3. Bridge thuis (Raspberry Pi of laptop die altijd aan staat)

De bridge moet op **hetzelfde netwerk** als de speakers staan.

**a. Bridge starten (Pi / Linux):**

```bash
curl -fsSL https://get.docker.com | sh && sudo usermod -aG docker $USER   # eenmalig, daarna opnieuw inloggen
git clone https://github.com/mdadevries/Sonos.git && cd Sonos/bridge && ./setup.sh
```

`setup.sh` maakt een geheim aan, start de bridge (en na elke herstart automatisch opnieuw) en print `BRIDGE_SECRET`. Zet dat in Vercel.

- Private repo? Clone met `gh repo clone mdadevries/Sonos` of een GitHub-token.
- Mac-laptop: Docker op macOS kan de speakers niet vinden. Gebruik `./run-local.sh` (Python 3.10+ nodig).
- Zonder Docker op een Pi: zie `bridge/sonos-bridge.service`.
- Vindt hij de speakers niet? Zet hun IP's in `bridge/.env` → `SONOS_IPS=192.168.1.21,192.168.1.22,192.168.1.23` en draai `./setup.sh` opnieuw. Geef ze dan wel een vast IP in je router.

**b. Tunnel: Tailscale Funnel (aangeraden, gratis, geen domein nodig):**

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up                       # log in (bv. met Google)
sudo tailscale funnel --bg 8787         # eerste keer: open de link die hij toont om Funnel aan te zetten
tailscale funnel status                 # toont je URL, bv. https://pi.tail1234.ts.net
```

Zet die URL in Vercel als `BRIDGE_URL` en redeploy. Funnel blijft aan na een herstart.

**Alternatief: Cloudflare Tunnel** (alleen als je een eigen domein bij Cloudflare hebt):
Zero Trust → Networks → Tunnels → Create tunnel (Cloudflared) → kopieer het token → zet in `bridge/.env` als `CLOUDFLARE_TUNNEL_TOKEN=...` → `./setup.sh` → in de tunnel een Public Hostname toevoegen, bv. `sonos.jouwdomein.nl` → `http://localhost:8787`.

Beveiliging: alleen `/health` is zonder geheim bereikbaar. Alles anders vraagt `BRIDGE_SECRET` (constant-time vergelijking), heeft rate limiting en blokkeert IP's na 10 foute pogingen. Het geheim staat alleen op de Vercel-server, nooit in de browser.

### 4. Eenmalig in de Sonos S1-app

- Spotify moet gekoppeld zijn aan Sonos (S1-app → Instellingen → Diensten). Zonder dat kan de bridge geen Spotify afspelen.
- Alleen bij nieuwe router of wifi: [speakers op het nieuwe wifi zetten](https://support.sonos.com/en/article/connect-sonos-to-a-new-router-or-wi-fi-network).
- Firmware-updates en speakers toevoegen blijven ook in de S1-app.

Klaar. Op de telefoon: open de site → deelmenu → **Zet op beginscherm** (iPhone) of **App installeren** (Android/Chrome).

---

## Debuggen (stuur de uitvoer naar mij terug)

Op de Pi, in `Sonos/bridge`:

```bash
docker logs --tail 80 sonos-bridge
curl -s http://127.0.0.1:8787/health
curl -s -H "Authorization: Bearer $(grep ^BRIDGE_SECRET= .env | cut -d= -f2)" http://127.0.0.1:8787/state | head -c 1500
tailscale funnel status
curl -s https://JOUW-TUNNEL-URL/health
```

Spotify speelt niet op Sonos? Test de koppeling direct:

```bash
docker exec sonos-bridge python -c "import soco;from soco.plugins.sharelink import ShareLinkPlugin as S;s=next(iter(soco.discover()));c=s.group.coordinator;c.clear_queue();print(S(c).add_share_link_to_queue('spotify:track:4uLU6hMCjMI75M1A2tKUQC'));c.play_from_queue(0)"
```

Web-app: Vercel → je project → **Logs**. In de app staat bij een fout ook de technische melding (grijs) onder de Nederlandse uitleg.

---

## Lokaal ontwikkelen

```bash
cd web && cp .env.example .env.local    # BRIDGE_URL=mock laten staan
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
bridge/   Python + SoCo + FastAPI, draait thuis
  app/service.py            alle Sonos-logica
  app/fake.py               nep-speakers voor tests en BRIDGE_MOCK=1
.github/workflows/          CI (lint, typecheck, tests, build) en Docker-image naar ghcr.io
```

## Bekende beperkingen

- Spotify developer mode: max 5 gebruikers, eigenaar moet Premium hebben, zoeken max 10 resultaten per soort.
- Nummers van playlists zie je alleen voor je eigen of gezamenlijke playlists; andere playlists kun je wel in z'n geheel afspelen.
- Populaire nummers per artiest bestaan niet meer in de Spotify-API; artiestenpagina toont albums en singles.
- Speelt een kamer via Spotify Connect (gestart vanuit de Spotify-app), dan beheert Spotify die wachtrij. Afspelen via deze app gebruikt de Sonos-wachtrij, en die kun je wel aanpassen.
