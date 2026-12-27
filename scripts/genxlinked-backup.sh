#!/usr/bin/env bash
# Nightly backup of genxlinked.com (Ghost on 10.0.1.44) to this box: database (articles, members, settings), images and
# theme, server setup. Read-only towards the site. Keeps 14 days in ~/a9n9/backups/genxlinked/<date>/ (mode 700: holds
# member emails and keys, treat as a secret).  Restore: gunzip < db.sql.gz | mysql ghost; untar content.tgz into the volume.
set -euo pipefail
umask 077
D="$HOME/a9n9/backups/genxlinked/$(date -u +%Y%m%d)"; mkdir -p "$D"; S="ssh -n -o BatchMode=yes -o ConnectTimeout=10 genxlinked"
$S 'docker exec ghost-db sh -c "exec mysqldump --single-transaction --no-tablespaces --set-gtid-purged=OFF -u root -p\"\$MYSQL_ROOT_PASSWORD\" ghost" 2>/dev/null | gzip' > "$D/db.sql.gz.part"
gunzip -c "$D/db.sql.gz.part" | tail -1 | grep -q "Dump completed" || { echo "$(date -u +%FT%TZ) FAILED: incomplete database dump" >> "$D/../backup.log"; exit 1; }
mv "$D/db.sql.gz.part" "$D/db.sql.gz"
$S 'sudo tar -C /var/lib/docker/volumes/genxlinked_ghost-content/_data --exclude=./logs -czf - .' > "$D/content.tgz.part"; gzip -t "$D/content.tgz.part"; mv "$D/content.tgz.part" "$D/content.tgz"
$S 'sudo tar -C /home/ubuntu/genxlinked --exclude=./code -czf - .' > "$D/setup.tgz.part"; gzip -t "$D/setup.tgz.part"; mv "$D/setup.tgz.part" "$D/setup.tgz"
find "$HOME/a9n9/backups/genxlinked" -mindepth 1 -maxdepth 1 -type d -name '20*' -mtime +14 -exec rm -rf {} +
echo "$(date -u +%FT%TZ) ok $(du -sh "$D" | cut -f1)" >> "$D/../backup.log"
