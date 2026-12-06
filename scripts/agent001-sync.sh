#!/bin/bash
# agent001-sync: agent001 lives inside its Rakazo computer on botvm since 2026-12-06 (tools, state, keys). The host still
# referees it from this box: balance watcher, KPI readings, predictions, invoicing, its public page. Those jobs keep reading
# and writing /home/ubuntu/a9n9/agent001 here; this job copies each kind of file in ONE fixed direction. Cron: every 2 minutes.
#
#   agent -> host   state/**            everything the agent writes (ledger notes, offers, samples, jobs, plan, journal ...)
#   agent -> host   state/pace-request.json, state/predictions/inbox/*   one-shot requests: taken from the agent, then handled here
#   host -> agent   the kit (bin/, lib/, SOUL.md) as built by rakazo/agent001/port.py, and the operator's files
#                   (policy.json, sell-only.json, goals.json, life-terms.json, fleet.json, affiliates.json), kpi/, predictions/
#   host -> agent   the files the host writes inside state/ (HOST_STATE below)
#   both, newer wins   state/jobs.json  (the agent opens jobs; the host adds the payment link)
# Logs the host writes into state/*.log stay here. Keys are never copied by this job (they were placed once, in secrets/).
set -u
BOT=cmxchglj2oyq0geblqwgskcz2
L=/home/ubuntu/a9n9/agent001
KIT=/home/ubuntu/a9n9/agent001-rakazo-kit/agent001
R="botvm:/var/lib/docker/volumes/rakazo_appdata/_data/homes/$BOT/agent001"
LOG=/home/ubuntu/a9n9/state/agent001-sync.log
RS=(rsync -a --timeout=60 --rsync-path="sudo rsync" -e "ssh -o BatchMode=yes -o ConnectTimeout=10")
HOST_STATE=(life.jsonl DEAD pace-current.json pace-applied.json pace.jsonl rakazo-usage.jsonl grok-usage.jsonl predictions.jsonl rules-feed/sent.json rules-feed/unsubscribed.json)

exec 9>/tmp/agent001-sync.lock; flock -n 9 || exit 0
# rebuild the kit when a tool, the SOUL or an operator file changed here since the last build
if [ -n "$(find "$L/bin" "$L/SOUL.md" /home/ubuntu/source/a9n9/rakazo/agent001/port.py -newer "$KIT/SOUL.md" -print -quit 2>/dev/null)" ]; then python3 /home/ubuntu/source/a9n9/rakazo/agent001/port.py /home/ubuntu/a9n9/agent001-rakazo-kit >/dev/null 2>>"$LOG" || echo "$(date -u +%FT%TZ) FAILED port" >> "$LOG"; fi
fail() { echo "$(date -u +%FT%TZ) FAILED $1" >> "$LOG"; }
ex=(); for f in "${HOST_STATE[@]}"; do ex+=(--exclude="/$f"); done

# 1. one-shot requests: move them off the agent's computer, so a handled request cannot come back
"${RS[@]}" --remove-source-files --include='/pace-request.json' --include='/predictions/' --include='/predictions/inbox/' --include='/predictions/inbox/*.json' --exclude='*' "$R/state/" "$L/state/" || fail requests
# 2. the agent's own files -> host (never the host's files, never logs; jobs.json only when the agent's copy is newer)
"${RS[@]}" --update "${ex[@]}" --exclude='*.log' --exclude='/pace-request.json' --exclude='/predictions/inbox/' "$R/state/" "$L/state/" || fail pull
# 3. the kit and the operator's files -> agent (checksums, so an edited tool or rule file is put back)
"${RS[@]}" --checksum --chown=1000:1000 --exclude='/node/' --exclude='/state/' --exclude='/secrets/' --exclude='/kpi/' --exclude='/predictions/' "$KIT/" "$R/" || fail kit
for f in policy.json sell-only.json goals.json life-terms.json fleet.json affiliates.json; do [ -f "$L/$f" ] && { "${RS[@]}" --checksum --chown=1000:1000 "$L/$f" "$R/$f" || fail "$f"; }; done
"${RS[@]}" --chown=1000:1000 --delete "$L/predictions/" "$R/predictions/" || fail predictions
"${RS[@]}" --chown=1000:1000 --exclude='/.email-cache.json' "$L/kpi/" "$R/kpi/" || fail kpi
# 4. the host's files inside state/ -> agent; a file the host removed (DEAD after a revival) is removed there too
for f in "${HOST_STATE[@]}"; do
  if [ -f "$L/state/$f" ]; then "${RS[@]}" --chown=1000:1000 "$L/state/$f" "$R/state/$f" || fail "state/$f"
  elif [ "$f" = DEAD ]; then ssh -o BatchMode=yes -o ConnectTimeout=10 botvm "sudo rm -f /var/lib/docker/volumes/rakazo_appdata/_data/homes/$BOT/agent001/state/DEAD" || fail "rm DEAD"; fi
done
# 5. jobs.json back when the host's copy is newer (it adds the payment link)
[ -f "$L/state/jobs.json" ] && { "${RS[@]}" --update --chown=1000:1000 "$L/state/jobs.json" "$R/state/jobs.json" || fail jobs; }
date -u +%FT%TZ > /home/ubuntu/a9n9/state/agent001-sync.last
