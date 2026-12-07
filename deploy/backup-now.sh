#!/bin/sh
# Manual backup from the VPS:  sh deploy/backup-now.sh
set -eu
cd "$(dirname "$0")/.."
f="backups/school_erp_manual_$(date +%Y%m%d_%H%M%S).dump"
docker compose exec -T db pg_dump -U erp -d school_erp -Fc > "$f"
echo "Saved $f"
