#!/bin/bash
# Backup SQLite database to S3
# Usage: ./scripts/backup-db-s3.sh
#
# Recommended: add to crontab on EC2 instance
#   0 */6 * * * /home/ec2-user/scripts/backup-db-s3.sh >> /var/log/stryda-backup.log 2>&1
#
# Prerequisites:
#   - AWS CLI installed (already on Amazon Linux)
#   - IAM role on EC2 instance with s3:PutObject permission, OR aws configure done
#   - S3 bucket created: aws s3 mb s3://stryda-backups

set -euo pipefail

DB_PATH="${DB_PATH:-/data/stryda.db}"
S3_BUCKET="${S3_BUCKET:-stryda-backups}"
TIMESTAMP=$(date -u +"%Y-%m-%dT%H%M%SZ")
BACKUP_DIR="/tmp/stryda-backups"
BACKUP_FILE="stryda-${TIMESTAMP}.db"
RETENTION_DAYS="${RETENTION_DAYS:-30}"

echo "[$(date -u)] Starting database backup..."

# Ensure backup directory exists
mkdir -p "$BACKUP_DIR"

# Use SQLite backup command (safe for active databases — creates a consistent snapshot)
if command -v sqlite3 &>/dev/null; then
    sqlite3 "$DB_PATH" ".backup '$BACKUP_DIR/$BACKUP_FILE'"
else
    # Fallback: copy with WAL checkpoint (less safe but works without sqlite3 CLI)
    cp "$DB_PATH" "$BACKUP_DIR/$BACKUP_FILE"
    cp "${DB_PATH}-wal" "$BACKUP_DIR/${BACKUP_FILE}-wal" 2>/dev/null || true
    cp "${DB_PATH}-shm" "$BACKUP_DIR/${BACKUP_FILE}-shm" 2>/dev/null || true
fi

# Compress the backup
gzip "$BACKUP_DIR/$BACKUP_FILE"
COMPRESSED="${BACKUP_DIR}/${BACKUP_FILE}.gz"

FILESIZE=$(du -h "$COMPRESSED" | cut -f1)
echo "[$(date -u)] Backup compressed: $FILESIZE"

# Upload to S3
aws s3 cp "$COMPRESSED" "s3://${S3_BUCKET}/backups/${BACKUP_FILE}.gz" \
    --storage-class STANDARD_IA \
    --quiet

echo "[$(date -u)] Uploaded to s3://${S3_BUCKET}/backups/${BACKUP_FILE}.gz"

# Cleanup local temp file
rm -f "$COMPRESSED"

# Remove S3 backups older than RETENTION_DAYS
CUTOFF_DATE=$(date -u -d "${RETENTION_DAYS} days ago" +"%Y-%m-%dT" 2>/dev/null || \
              date -u -v-${RETENTION_DAYS}d +"%Y-%m-%dT" 2>/dev/null || echo "")

if [ -n "$CUTOFF_DATE" ]; then
    echo "[$(date -u)] Cleaning up backups older than ${RETENTION_DAYS} days..."
    aws s3 ls "s3://${S3_BUCKET}/backups/" | while read -r line; do
        FILE_DATE=$(echo "$line" | awk '{print $1}')
        FILE_NAME=$(echo "$line" | awk '{print $4}')
        if [[ "$FILE_DATE" < "$CUTOFF_DATE" && -n "$FILE_NAME" ]]; then
            aws s3 rm "s3://${S3_BUCKET}/backups/${FILE_NAME}" --quiet
            echo "  Deleted old backup: $FILE_NAME"
        fi
    done
fi

echo "[$(date -u)] Backup complete."
