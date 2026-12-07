#!/bin/sh
# Runs inside the backup container: one pg_dump at ~02:00 Asia/Yangon every day, prune old files.
set -eu
while true; do
  now=$(TZ=Asia/Yangon date +%H%M)
  if [ "$now" = "0200" ] || [ ! -f /backups/.first-done ]; then
    f="/backups/school_erp_$(TZ=Asia/Yangon date +%Y%m%d_%H%M).dump"
    pg_dump -h db -U erp -d school_erp -Fc -f "$f.tmp" && mv "$f.tmp" "$f" && echo "backup ok: $f"
    if [ -d /uploads ]; then
      u="/backups/uploads_$(TZ=Asia/Yangon date +%Y%m%d_%H%M).tar.gz"
      tar -czf "$u.tmp" -C /uploads . && mv "$u.tmp" "$u" && echo "uploads ok: $u"
      find /backups -name 'uploads_*.tar.gz' -mtime +"${BACKUP_KEEP_DAYS:-30}" -delete
    fi
    touch /backups/.first-done
    find /backups -name 'school_erp_*.dump' -mtime +"${BACKUP_KEEP_DAYS:-30}" -delete
    sleep 61
  fi
  sleep 30
done
