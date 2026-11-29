#!/usr/bin/env bash
# Haalt de autostart van de bridge weg (je code en .env blijven staan).
set -euo pipefail
LABEL="nl.thuis.sonos-bridge"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
TS=$(command -v tailscale || echo /Applications/Tailscale.app/Contents/MacOS/Tailscale)
[ -x "$TS" ] && "$TS" funnel --https=443 off 2>/dev/null || true
echo "Bridge-autostart verwijderd."
