#!/usr/bin/env bash
set -euo pipefail

# Sukhochaya HRMS — Automated Encrypted PostgreSQL Backup
# Schedule via cron: 30 2 * * * /opt/sukhochaya/scripts/backup-db.sh

: "${DATABASE_URL:?DATABASE_URL must be set}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE must be set}"
: "${BACKUP_S3_BUCKET:?BACKUP_S3_BUCKET must be set (e.g. s3://sukhochaya-backups/pg)}"

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

DUMP_FILE="$TMP_DIR/sukhochaya_hrms_${TIMESTAMP}.dump"
ENC_FILE="${DUMP_FILE}.enc"

echo "[$(date -u)] Starting pg_dump..."
pg_dump "$DATABASE_URL" -Fc --no-owner --no-acl -f "$DUMP_FILE"

echo "[$(date -u)] Encrypting dump with AES-256-CBC (PBKDF2)..."
openssl enc -aes-256-cbc -salt -pbkdf2 -iter 100000 \
  -in "$DUMP_FILE" \
  -out "$ENC_FILE" \
  -pass env:BACKUP_PASSPHRASE

echo "[$(date -u)] Uploading encrypted backup to ${BACKUP_S3_BUCKET}/..."
aws s3 cp "$ENC_FILE" "${BACKUP_S3_BUCKET}/sukhochaya_hrms_${TIMESTAMP}.dump.enc" --sse AES256

echo "[$(date -u)] Backup completed: sukhochaya_hrms_${TIMESTAMP}.dump.enc"
