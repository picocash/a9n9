#!/usr/bin/env bash
# botvm-backup: nightly copy of the Rakazo instance on botvm to this box (off the VM).
#   1. database: pg_dump in custom format (consistent while the stack runs)
#   2. bot homes and artifacts: the rakazo_appdata volume, without browser caches
#   3. config: /opt/rakazo (holds the content-encryption key: without it a restored database is unreadable), Caddyfile, daemon.json
# Kept 14 days in ~/a9n9/backups/botvm/<date>/ (mode 700; it contains secrets). Restore notes: docs/botvm-restore.md.
# Cron on .101: 35 3 * * *   Log: ~/a9n9/state/botvm-backup.log (one line per run; "FAILED" on any error).
set -uo pipefail
HOST=${BOTVM_SSH:-botvm}; ROOT=/home/ubuntu/a9n9/backups/botvm; DAY=$(date -u +%F); OUT=$ROOT/$DAY; LOG=/home/ubuntu/a9n9/state/botvm-backup.log
KEEP=${BOTVM_BACKUP_KEEP:-14}
umask 077; mkdir -p "$OUT"
fail() { echo "$(date -u +%FT%TZ) FAILED $1" >> "$LOG"; echo "FAILED $1" >&2; exit 1; }
S="ssh -o BatchMode=yes -o ConnectTimeout=10 $HOST"

$S 'docker exec rakazo-postgres-1 sh -c "pg_dump -U \$POSTGRES_USER -d \$POSTGRES_DB -Fc"' > "$OUT/db.dump.tmp" || fail "pg_dump"
[ "$(stat -c %s "$OUT/db.dump.tmp")" -gt 100000 ] || fail "pg_dump too small"
mv "$OUT/db.dump.tmp" "$OUT/db.dump"

$S "sudo tar -C /var/lib/docker/volumes/rakazo_appdata/_data --warning=no-file-changed --exclude='*/Cache/*' --exclude='*/Code Cache/*' --exclude='*/GPUCache/*' --exclude='*/Service Worker/CacheStorage/*' -czf - . ; exit 0" > "$OUT/appdata.tgz.tmp" || fail "appdata"
tar -tzf "$OUT/appdata.tgz.tmp" >/dev/null 2>&1 || fail "appdata archive unreadable"
mv "$OUT/appdata.tgz.tmp" "$OUT/appdata.tgz"

$S "sudo tar -czf - /opt/rakazo /etc/caddy/Caddyfile /etc/docker/daemon.json 2>/dev/null; exit 0" > "$OUT/config.tgz.tmp" || fail "config"
# list first, then search: with pipefail, `tar | grep -q` fails when grep stops reading early
LIST=$(tar -tzf "$OUT/config.tgz.tmp" 2>/dev/null) || fail "config archive unreadable"
grep -q 'opt/rakazo/.env$' <<<"$LIST" || fail "config archive has no .env"
mv "$OUT/config.tgz.tmp" "$OUT/config.tgz"

$S 'docker ps --format "{{.Names}} {{.Image}}" | grep rakazo; docker images --digests --format "{{.Repository}}:{{.Tag}} {{.Digest}}" | grep rakazo' > "$OUT/versions.txt" 2>/dev/null

# keep the newest $KEEP day folders
ls -1d "$ROOT"/20??-??-?? 2>/dev/null | sort | head -n -"$KEEP" | while read -r d; do rm -rf "$d"; done
echo "$(date -u +%FT%TZ) ok db=$(du -h "$OUT/db.dump" | cut -f1) appdata=$(du -h "$OUT/appdata.tgz" | cut -f1) config=$(du -h "$OUT/config.tgz" | cut -f1) kept=$(ls -1d "$ROOT"/20??-??-?? | wc -l)" >> "$LOG"
