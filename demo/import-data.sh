#!/usr/bin/env bash
# Run on the server, in demo/:   ./import-data.sh ~/demo-data.tar.gz
# REPLACES this server's database and product photos with the ones from your Mac
# (made by ./demo/export-from-mac.sh). Then starts everything.
set -euo pipefail
cd "$(dirname "$0")"

fail() { echo "✗ $*" >&2; exit 1; }
file=${1:-}
[[ -n "${file}" && -f "${file}" ]] || fail "usage: ./import-data.sh <demo-data.tar.gz>"
[[ -f .env && -f api.env ]] || fail "create .env and api.env first (see README.md)"

read -r -p "This deletes ALL data on this server and loads ${file}. Type REPLACE to go on: " answer
[[ "${answer}" == "REPLACE" ]] || fail "cancelled"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
tar -xzf "${file}" -C "$tmp"
[[ -f "$tmp/database.dump" ]] || fail "${file} has no database.dump"
mkdir -p "$tmp/photos"

echo "→ Stopping the website and the API"
docker compose stop caddy web api > /dev/null 2>&1 || true

echo "→ Starting the database, Redis and photo storage"
docker compose up -d --wait postgres redis storage
docker compose run --rm storage-init > /dev/null

echo "→ Database"
docker compose exec -T postgres psql -q -U shop -d clothing_shop -v ON_ERROR_STOP=1 \
  -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;' > /dev/null 2>&1
docker compose exec -T postgres pg_restore -U shop -d clothing_shop \
  --no-owner --no-privileges --exit-on-error < "$tmp/database.dump"
docker compose exec -T redis redis-cli FLUSHALL > /dev/null # old cached pages

echo "→ Photos"
docker compose run --rm --no-deps -v "$tmp/photos:/photos:ro" --entrypoint aws storage-init \
  --endpoint-url http://storage:9000 s3 sync /photos s3://shop-photos --delete --only-show-errors

echo "→ Starting everything"
docker compose up -d
products=$(docker compose exec -T postgres psql -U shop -d clothing_shop -tAc \
  'select count(*) from products where deleted_at is null')
echo "✓ Imported: ${products} products"
