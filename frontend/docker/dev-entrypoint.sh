#!/bin/sh
# Dev container start-up (docker compose "web" service). Same idea as the API's:
# node_modules lives in a Docker volume, so re-install whenever package-lock.json changes.
set -e
cd /app

LOCK_HASH="$(sha256sum package-lock.json | cut -d' ' -f1)"
STAMP=node_modules/.package-lock.sha256

if [ ! -f "$STAMP" ] || [ "$(cat "$STAMP")" != "$LOCK_HASH" ]; then
  echo "package-lock.json changed — installing dependencies..."
  npm install --no-save --no-audit --no-fund
  echo "$LOCK_HASH" > "$STAMP"
fi

exec npx nuxt dev --host 0.0.0.0 --port 3000
