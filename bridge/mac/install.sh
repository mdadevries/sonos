#!/usr/bin/env bash
# Maakt van je MacBook de Sonos-bridge. Start vanzelf als je inlogt, en herstart als hij crasht.
# Gebruik (in Terminal):  cd Sonos/bridge/mac && ./install.sh
set -euo pipefail

BRIDGE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
LABEL="nl.thuis.sonos-bridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/thuis-bridge.log"
PORT=8787

say() { printf "\n\033[1m%s\033[0m\n" "$*"; }

# 1. Python 3.10+ (macOS heeft standaard 3.9; dan gebruiken we uv, dat Python zelf regelt)
say "1/4  Python klaarzetten"
cd "$BRIDGE_DIR"
export PATH="$HOME/.local/bin:$PATH"   # waar uv zichzelf installeert
PY=""
for c in python3.13 python3.12 python3.11 python3.10 python3; do
  if command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; sys.exit(0 if sys.version_info >= (3,10) else 1)' 2>/dev/null; then
    PY="$(command -v "$c")"; break
  fi
done
# Bestaat de omgeving al met een goede Python? Dan alleen bijwerken.
if [ -x .venv/bin/python ] && .venv/bin/python -c 'import sys; sys.exit(0 if sys.version_info >= (3,10) else 1)' 2>/dev/null; then
  if command -v uv >/dev/null 2>&1; then
    uv pip install --python .venv/bin/python -q -r requirements.txt
  else
    .venv/bin/python -m pip install -q -r requirements.txt
  fi
elif [ -z "$PY" ]; then
  if ! command -v uv >/dev/null 2>&1; then
    echo "Geen Python 3.10+ gevonden, ik installeer uv (regelt Python voor je)..."
    curl -LsSf https://astral.sh/uv/install.sh | sh
    export PATH="$HOME/.local/bin:$PATH"
  fi
  uv venv --clear --python 3.12 .venv
  uv pip install --python .venv/bin/python -q -r requirements.txt
else
  "$PY" -m venv --clear .venv
  .venv/bin/pip install -q --upgrade pip
  .venv/bin/pip install -q -r requirements.txt
fi

# 2. Geheim
say "2/4  Geheim aanmaken"
if [ ! -f .env ]; then
  cp .env.example .env
  SECRET=$(openssl rand -hex 32)
  sed -i '' "s/^BRIDGE_SECRET=.*/BRIDGE_SECRET=${SECRET}/" .env
  chmod 600 .env
  echo "Nieuw geheim opgeslagen in bridge/.env"
else
  echo "bridge/.env bestaat al, die gebruik ik"
fi

# 3. Automatisch starten bij inloggen (launchd)
say "3/4  Automatisch starten bij inloggen"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>WorkingDirectory</key><string>$BRIDGE_DIR</string>
  <key>ProgramArguments</key>
  <array>
    <string>$BRIDGE_DIR/.venv/bin/python</string>
    <string>-m</string>
    <string>app.main</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PLIST
DOMAIN="gui/$(id -u)"
# Oude versie netjes stoppen en wachten tot macOS hem echt heeft losgelaten
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
for _ in $(seq 1 20); do
  launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1 || break
  sleep 0.5
done
if ! launchctl bootstrap "$DOMAIN" "$PLIST" 2>/dev/null; then
  sleep 3
  launchctl bootstrap "$DOMAIN" "$PLIST" 2>/dev/null || launchctl load -w "$PLIST"
fi
launchctl kickstart -k "$DOMAIN/$LABEL" 2>/dev/null || true
OK=0
for _ in $(seq 1 15); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then OK=1; break; fi
  sleep 1
done
if [ "$OK" = 1 ]; then
  echo "Bridge draait op http://127.0.0.1:$PORT"
else
  echo "Bridge start niet. Kijk in: $LOG"
  tail -20 "$LOG" || true
  exit 1
fi

# 4. Tailscale Funnel (vaste https-URL, gratis)
say "4/4  Bereikbaar maken via Tailscale Funnel"
TS=""
if command -v tailscale >/dev/null 2>&1; then TS="tailscale"
elif [ -x /Applications/Tailscale.app/Contents/MacOS/Tailscale ]; then TS="/Applications/Tailscale.app/Contents/MacOS/Tailscale"
fi
if [ -z "$TS" ]; then
  echo "Tailscale ontbreekt. Installeer de app: https://tailscale.com/download/mac"
  echo "Log in, en draai daarna dit script opnieuw."
else
  if "$TS" funnel --bg "$PORT"; then
    "$TS" funnel status || true
  else
    echo "Funnel aanzetten lukte niet. Open de link hierboven (eenmalig Funnel toestaan) en draai het script opnieuw."
  fi
fi

say "Klaar"
echo "Zet in Vercel (Settings → Environment Variables), daarna Redeploy:"
echo "  BRIDGE_URL     = de https://...ts.net-URL hierboven (zonder / aan het eind)"
echo "  BRIDGE_SECRET  = $(grep '^BRIDGE_SECRET=' .env | cut -d= -f2)"
echo
echo "Vindt hij de speakers niet? Systeeminstellingen → Privacy en beveiliging → Lokaal netwerk → zet python aan."
echo "Logboek: $LOG"
