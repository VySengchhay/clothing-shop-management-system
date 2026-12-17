#!/usr/bin/env bash
# Run on your Mac, in the project folder, while the development stack runs (docker compose up -d):
#   ./demo/export-from-mac.sh
# Makes demo-data.tar.gz: the database (products, orders, staff, …) and every product photo.
# Copy it to the server and run ./import-data.sh there.
set -euo pipefail
cd "$(dirname "$0")/.."

fail() { echo "✗ $*" >&2; exit 1; }
[[ -f docker-compose.yml ]] || fail "run this from the project folder"
docker compose ps --status running --services | grep -qx postgres || fail "postgres is not running: docker compose up -d"
docker compose ps --status running --services | grep -qx storage || fail "storage is not running: docker compose up -d"

bucket=$(grep -E '^S3_BUCKET=' backend/.env 2>/dev/null | tail -n1 | cut -d= -f2- || true)
bucket=${bucket:-clothing-shop-dev}

work=.demo-export
rm -rf "$work"
mkdir -p "$work/photos"
trap 'rm -rf "$work"' EXIT

echo "→ Database"
docker compose exec -T postgres pg_dump -U shop -d clothing_shop -Fc --no-owner --no-privileges \
  > "$work/database.dump"

echo "→ Photos (bucket ${bucket})"
network=$(docker inspect -f '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}}{{end}}' \
  "$(docker compose ps -q storage)")
docker run --rm --network "$network" -v "$PWD/$work/photos:/photos" \
  -e AWS_ACCESS_KEY_ID=shop_dev_access -e AWS_SECRET_ACCESS_KEY=shop_dev_secret_key \
  -e AWS_DEFAULT_REGION=us-east-1 \
  amazon/aws-cli --endpoint-url http://storage:9000 s3 sync "s3://${bucket}" /photos --only-show-errors

tar -czf demo-data.tar.gz -C "$work" .
photos=$(find "$work/photos" -type f | wc -l | tr -d ' ')
echo "✓ demo-data.tar.gz ($(du -h demo-data.tar.gz | cut -f1), ${photos} photo files)"
echo "  Copy it to the server, e.g.: gcloud compute scp demo-data.tar.gz <vm-name>:~ --zone=<zone>"
