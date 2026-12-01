# botvm (Rakazo): backup, restore, upgrade

botvm is Proxmox VM 108 (10.0.1.47, `ssh botvm`). Rakazo lives in `/opt/rakazo` (compose file `docker-compose.images.yml`, settings `.env`).
The compose command is always:

    sudo docker compose -p rakazo --env-file /opt/rakazo/.env -f /opt/rakazo/docker-compose.images.yml <command>

## What is backed up
`scripts/botvm-backup.sh` runs on the .101 box at 03:35 local every night and keeps 14 days in `~/a9n9/backups/botvm/<date>/` (mode 700):

| File | Content |
|---|---|
| `db.dump` | the whole Rakazo database, `pg_dump -Fc` |
| `appdata.tgz` | the `rakazo_appdata` volume: every bot's home folder and artifacts, without browser caches |
| `config.tgz` | `/opt/rakazo` (settings, compose file), Caddyfile, Docker daemon settings |
| `versions.txt` | image tags and digests that were running |

`config.tgz` holds `/opt/rakazo/.env`, which holds the content-encryption key. A database restored without that exact key is unreadable. Treat the backup folder as a secret.
The backups sit on one machine. There is no second copy yet.

## Restore on a fresh VM
1. Install Docker. Unpack `config.tgz` at `/` (gives `/opt/rakazo`, the Caddyfile, `/etc/docker/daemon.json`). Install Caddy and the TLS files the Caddyfile names.
2. Start only the database: `... up -d postgres`, wait until healthy.
3. Load the dump: `docker exec -i rakazo-postgres-1 sh -c 'pg_restore -U $POSTGRES_USER -d $POSTGRES_DB --clean --if-exists --no-owner' < db.dump`
4. Unpack the homes: `sudo tar -C /var/lib/docker/volumes/rakazo_appdata/_data -xzf appdata.tgz`
5. Start the rest: `... up -d --wait`. Run `sudo /opt/rakazo/restrict-computer-egress.sh` if the DOCKER-USER rules are missing (`sudo iptables -S DOCKER-USER` should list drops for private ranges).
6. Check: UI answers, `scripts/botvm-watch.mjs --print` says "all fine", one bot completes a run.

Tested 2026-12-01: `db.dump` restored into a scratch Postgres 16 with the same row counts as live (bots, runs, messages, users, routines). pg_restore reported 4 ignored errors about roles that only exist on botvm. Steps 4 to 6 have not been rehearsed on a second VM.

## Upgrade on purpose
Versions are pinned in `.env` (`RAKAZO_IMAGE_TAG`, `RAKAZO_COMPUTER_IMAGE_TAG`, both `sha-<commit>`). Rakazo's own updater is not scheduled.
1. Run `scripts/botvm-backup.sh` and confirm the "ok" line.
2. Pick the new `sha-<commit>` tag that exists for both `app` and `computer` images; `docker pull` both.
3. Copy `.env` to `.env.bak-<date>`, change the two tags, then `... up -d --wait` between a bot's hourly runs.
4. Prove it: `scripts/rakazo-agent.mjs create rakazo/agents/agent-test.json` needs a new test name each time (a removed bot's address name stays reserved), then `check`, then `remove`.
5. To go back: restore `.env.bak-<date>` and `... up -d --wait`. If the new version migrated the database, restore `db.dump` too.

## Settings changed on 2026-12-01
Sign-ups off (`SIGNUPS_ENABLED=false`); bot computers 4 GB (`RAKAZO_COMPUTER_MEMORY=4g`; existing computers were raised with `docker update`); container logs capped at 5 x 20 MB (`/etc/docker/daemon.json`); previous settings in `/opt/rakazo/.env.bak-2026-12-01-hardening`.

## Watch
`scripts/botvm-watch.mjs` runs every 10 minutes on .101 and posts to Buzz #team only when the set of problems changes. Log: `~/a9n9/state/botvm-watch.log`.
