#!/usr/bin/env bash
# Daily SQLite snapshot of stryda.db uploaded to S3 with a date-stamped key.
#
# Cron entry (EC2 crontab — runs at 02:15 UTC daily):
#   15 2 * * * /opt/stryda/scripts/backup_db.sh >> /var/log/stryda-backup.log 2>&1
#
# Environment:
#   DB_PATH          default /data/stryda.db
#   S3_BUCKET        default stryda-backups
#   S3_PREFIX        default backups/daily
#   RETENTION_DAYS   default 30 (informational — cleanup is done via the S3
#                    lifecycle policy documented below, not this script)
#
# Retention (S3 lifecycle — document here, apply once out-of-band):
#   Rule: "expire-daily-backups"
#   Prefix: s3://${S3_BUCKET}/${S3_PREFIX}/
#   Action: Expiration after 30 days
#   Apply with:
#     aws s3api put-bucket-lifecycle-configuration \
#       --bucket "$S3_BUCKET" \
#       --lifecycle-configuration file://scripts/s3-lifecycle.json
#   (Lifecycle rules apply on the bucket, not the object — the daily script
#   does not delete anything itself, so a lifecycle misconfiguration can
#   never cause the snapshot itself to vanish.)

set -euo pipefail

DB_PATH="${DB_PATH:-/data/stryda.db}"
S3_BUCKET="${S3_BUCKET:-stryda-backups}"
S3_PREFIX="${S3_PREFIX:-backups/daily}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"

if [[ ! -f "$DB_PATH" ]]; then
    echo "[backup_db] ERROR: DB_PATH not found: $DB_PATH" >&2
    exit 1
fi

TIMESTAMP=$(date -u +"%Y-%m-%d")
FULL_TIMESTAMP=$(date -u +"%Y-%m-%dT%H%M%SZ")
WORK_DIR=$(mktemp -d -t stryda-backup-XXXXXXXX)
SNAPSHOT="${WORK_DIR}/stryda-${FULL_TIMESTAMP}.db"

cleanup() {
    rm -rf "$WORK_DIR"
}
trap cleanup EXIT

echo "[backup_db] Starting snapshot: $DB_PATH -> $SNAPSHOT"

# Prefer sqlite3 .backup — safe while writers are active; gives a consistent
# snapshot without us having to coordinate with WAL checkpointing. Fall back
# to a plain cp of the main file + WAL/SHM sidecars only if sqlite3 is
# missing (which shouldn't happen in our AMI, but cron jobs that silently
# skip are the worst failure mode).
if command -v sqlite3 >/dev/null 2>&1; then
    sqlite3 "$DB_PATH" ".backup '$SNAPSHOT'"
else
    cp "$DB_PATH" "$SNAPSHOT"
    cp "${DB_PATH}-wal" "${SNAPSHOT}-wal" 2>/dev/null || true
    cp "${DB_PATH}-shm" "${SNAPSHOT}-shm" 2>/dev/null || true
fi

gzip -9 "$SNAPSHOT"
COMPRESSED="${SNAPSHOT}.gz"
SIZE=$(du -h "$COMPRESSED" | cut -f1)

S3_KEY="${S3_PREFIX}/${TIMESTAMP}/stryda-${FULL_TIMESTAMP}.db.gz"
echo "[backup_db] Uploading ${SIZE} -> s3://${S3_BUCKET}/${S3_KEY}"

aws s3 cp "$COMPRESSED" "s3://${S3_BUCKET}/${S3_KEY}" \
    --storage-class STANDARD_IA \
    --only-show-errors

echo "[backup_db] Complete. Retention handled by S3 lifecycle (${RETENTION_DAYS}d)."
