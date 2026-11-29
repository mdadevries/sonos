#!/usr/bin/env bash
# Eén commando om de bridge te starten:  ./setup.sh
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker ontbreekt. Installeer het met:  curl -fsSL https://get.docker.com | sh"
  echo "en daarna:  sudo usermod -aG docker \$USER  (opnieuw inloggen)"
  exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
  SECRET=$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
  sed -i.bak "s/^BRIDGE_SECRET=.*/BRIDGE_SECRET=${SECRET}/" .env && rm -f .env.bak
  chmod 600 .env
  echo "Nieuw geheim aangemaakt in bridge/.env"
fi

PROFILE=()
if grep -q '^CLOUDFLARE_TUNNEL_TOKEN=.\+' .env; then
  PROFILE=(--profile cloudflare)
fi

docker compose "${PROFILE[@]}" up -d --build

echo
echo "Bridge draait. Controle:  curl -s http://127.0.0.1:8787/health"
echo "BRIDGE_SECRET voor Vercel:"
grep '^BRIDGE_SECRET=' .env | cut -d= -f2
