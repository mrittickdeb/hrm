#!/usr/bin/env bash
set -euo pipefail

# Sukhochaya HRMS — Monthly Automated Backup Restore Drill
# Usage: RESTORE_DATABASE_URL=... BACKUP_PASSPHRASE=... BACKUP_OBJECT=s3://.../file.dump.enc ./scripts/restore-drill.sh

: "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL must be set to an isolated staging DB}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE must be set}"
: "${BACKUP_OBJECT:?BACKUP_OBJECT s3 URI must be set}"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

ENC_FILE="$TMP_DIR/backup.dump.enc"
DUMP_FILE="$TMP_DIR/backup.dump"

echo "[$(date -u)] Downloading $BACKUP_OBJECT..."
aws s3 cp "$BACKUP_OBJECT" "$ENC_FILE"

echo "[$(date -u)] Decrypting backup..."
openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 \
  -in "$ENC_FILE" \
  -out "$DUMP_FILE" \
  -pass env:BACKUP_PASSPHRASE

echo "[$(date -u)] Restoring into staging DB..."
pg_restore --clean --if-exists --no-owner --no-acl -d "$RESTORE_DATABASE_URL" "$DUMP_FILE"

echo "[$(date -u)] Verifying critical table row counts..."
psql "$RESTORE_DATABASE_URL" -c 'SELECT count(*) AS employees FROM "Employee"; SELECT count(*) AS payslips FROM "Payslip"; SELECT count(*) AS audit_logs FROM "AuditLog";'

echo "[$(date -u)] Restore drill passed successfully."
