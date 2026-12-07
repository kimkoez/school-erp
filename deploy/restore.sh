#!/bin/sh
# DESTRUCTIVE: replaces the whole database with a backup file.
#   sh deploy/restore.sh backups/school_erp_YYYYMMDD_HHMM.dump
set -eu
cd "$(dirname "$0")/.."
[ -f "${1:-}" ] || { echo "usage: sh deploy/restore.sh <file.dump>"; exit 1; }
printf "This will REPLACE all data in the live database with %s. Type RESTORE to continue: " "$1"
read ans; [ "$ans" = "RESTORE" ] || { echo "cancelled"; exit 1; }
docker compose stop app
docker compose exec -T db pg_restore -U erp -d school_erp --clean --if-exists --no-owner < "$1"
docker compose start app
echo "Restored from $1"
