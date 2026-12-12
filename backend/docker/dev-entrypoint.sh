#!/bin/sh
# Dev container start-up (docker compose "api" service).
# node_modules lives in a Docker volume that survives rebuilds, so a new package added to
# package.json would otherwise be missing. Re-install whenever package-lock.json changes.
set -e
cd /app

LOCK_HASH="$(sha256sum package-lock.json | cut -d' ' -f1)"
STAMP=node_modules/.package-lock.sha256

if [ ! -f "$STAMP" ] || [ "$(cat "$STAMP")" != "$LOCK_HASH" ]; then
  echo "package-lock.json changed — installing dependencies..."
  # --no-save: never rewrite package-lock.json from inside the container
  npm install --no-save --no-audit --no-fund
  echo "$LOCK_HASH" > "$STAMP"
fi

# The source is bind-mounted over /app, so (re)generate the Prisma client.
npx prisma generate

exec npm run start:dev
