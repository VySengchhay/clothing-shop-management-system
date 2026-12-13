#!/usr/bin/env bash
# Restore the database from a backup file. REPLACES all current data.
#   ./restore.sh backups/clothing_shop_2026-12-13_030000.dump
# A backup that is only in S3: download it with your own AWS account into deploy/backups/
# first (the VM's backup keys can only upload, on purpose).
set -euo pipefail
cd "$(dirname "$0")"

file="${1:-}"
[[ -n "${file}" && -f "${file}" ]] || { echo "Usage: ./restore.sh backups/<file>.dump" >&2; exit 1; }

echo "This replaces ALL data in the shop database with ${file}."
read -r -p "Type RESTORE to continue: " answer
[[ "${answer}" == "RESTORE" ]] || { echo "Cancelled."; exit 1; }

# Read the chosen backup into a temporary copy first: nothing below can change it.
work=$(mktemp)
trap 'rm -f "${work}"' EXIT
cp "${file}" "${work}"

echo "→ Safety copy of the current database first"
docker compose run --rm backup now

echo "→ Stopping the API"
docker compose stop api

echo "→ Restoring"
docker compose exec -T postgres dropdb -U shop --if-exists --force clothing_shop
docker compose exec -T postgres createdb -U shop clothing_shop
docker compose exec -T postgres pg_restore -U shop -d clothing_shop --no-owner --exit-on-error < "${work}"

echo "→ Starting the API"
docker compose up -d --wait api
echo "✓ Restored ${file}"
