#!/bin/sh
# Daily PostgreSQL backup.
#   backup.sh        wait for BACKUP_TIME every day, then back up (the container's normal job)
#   backup.sh now    back up once and exit:  docker compose run --rm backup now
set -u

KEEP_LOCAL_DAYS="${KEEP_LOCAL_DAYS:-7}"
BACKUP_TIME="${BACKUP_TIME:-03:00}"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S %Z') backup: $*"; }

run_backup() {
  # Seconds in the name, and never over an existing file (a backup being restored, for example).
  stamp=$(date +%Y-%m-%d_%H%M%S)
  file="/backups/clothing_shop_${stamp}.dump"
  n=2
  while [ -e "${file}" ]; do
    file="/backups/clothing_shop_${stamp}-${n}.dump"
    n=$((n + 1))
  done

  # Custom format: compressed, and pg_restore can restore one table if needed.
  if ! pg_dump --format=custom --no-owner --file="${file}.part"; then
    rm -f "${file}.part"
    log "FAILED: pg_dump did not finish"
    return 1
  fi
  mv "${file}.part" "${file}"
  log "wrote ${file} ($(du -h "${file}" | cut -f1))"

  if [ -n "${BACKUP_S3_BUCKET:-}" ]; then
    if aws s3 cp "${file}" "s3://${BACKUP_S3_BUCKET}/postgres/$(basename "${file}")" --only-show-errors; then
      log "uploaded to s3://${BACKUP_S3_BUCKET}/postgres/"
    else
      log "FAILED: upload to S3 (the copy on the VM is kept)"
      return 1
    fi
  else
    log "BACKUP_S3_BUCKET is not set: the backup is only on this VM"
  fi

  find /backups -name 'clothing_shop_*.dump' -mtime +"${KEEP_LOCAL_DAYS}" -delete
  return 0
}

if [ "${1:-}" = "now" ]; then
  run_backup
  exit $?
fi

log "daily backup at ${BACKUP_TIME} (${TZ:-UTC}), keeping ${KEEP_LOCAL_DAYS} days on the VM"
while true; do
  now=$(date +%s)
  next=$(date -d "$(date +%Y-%m-%d) ${BACKUP_TIME}" +%s)
  [ "${next}" -le "${now}" ] && next=$((next + 86400))
  sleep $((next - now))
  run_backup || true
done
