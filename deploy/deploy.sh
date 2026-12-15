#!/usr/bin/env bash
# Deploy (or roll back) the API and the website on this VM.
#   ./deploy.sh               newest version built from main
#   ./deploy.sh sha-1a2b3c4   a given version (see .deploy-history or GitHub → Packages)
# Steps: download images → start database/Redis/backup → run migrations → start the API and the
# website → check both.
set -euo pipefail
cd "$(dirname "$0")"

TAG="${1:-latest}"
fail() { echo "✗ $*" >&2; exit 1; }

[[ -f .env ]] || fail "deploy/.env is missing (copy .env.example and fill it in)"
[[ -f api.env ]] || fail "deploy/api.env is missing (copy api.env.example and fill it in)"
for key in POSTGRES_PASSWORD REDIS_PASSWORD; do
  value=$(grep -E "^${key}=" .env | cut -d= -f2- || true)
  [[ -n "${value}" ]] || fail "${key} is empty in deploy/.env"
  # The passwords go inside connection URLs: letters and digits only (openssl rand -hex 24).
  [[ "${value}" =~ ^[A-Za-z0-9]{16,}$ ]] || fail "${key} must be 16+ letters/digits only"
done

# Remember the version in .env, so a later "docker compose up -d" keeps the same one.
if grep -qE '^API_TAG=' .env; then
  sed -i "s/^API_TAG=.*/API_TAG=${TAG}/" .env
else
  echo "API_TAG=${TAG}" >> .env
fi
export API_TAG="${TAG}"

if [[ "${SKIP_PULL:-}" == "1" ]]; then
  echo "→ Using local images (${TAG})" # CI: images were just built on this machine
  docker compose build backup
else
  echo "→ Downloading images (${TAG})"
  docker compose --profile release pull api migrate web
  docker compose build --pull backup
fi

echo "→ Starting PostgreSQL, Redis and the backup job"
docker compose up -d --wait postgres redis backup

echo "→ Running database migrations"
docker compose --profile release run --rm migrate

echo "→ Starting the API"
docker compose up -d --wait --wait-timeout 120 api

echo "→ Checking /ready"
ready=0
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:4000/ready > /dev/null; then ready=1; break; fi
  sleep 2
done
if [[ "${ready}" != 1 ]]; then
  docker compose logs --tail 80 api
  fail "the API did not become ready — previous versions are listed in deploy/.deploy-history (./deploy.sh <tag> to go back)"
fi

echo "→ Starting the website"
docker compose up -d web
echo "→ Checking the website"
for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null http://127.0.0.1:3000/login; then
    revision=$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' \
      "ghcr.io/vysengchhay/clothing-shop-api:${TAG}" 2>/dev/null || echo unknown)
    echo "$(date '+%Y-%m-%d %H:%M:%S') ${TAG} ${revision}" >> .deploy-history
    echo "✓ Deployed ${TAG} (commit ${revision:0:7}): API and website"
    docker image prune -f > /dev/null
    exit 0
  fi
  sleep 2
done
docker compose logs --tail 80 web
fail "the website did not start — the API is running; previous versions are in deploy/.deploy-history"
