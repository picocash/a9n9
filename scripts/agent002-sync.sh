#!/bin/bash
# agent002-sync: agent002 lives inside its Rakazo computer on botvm since 2026-12-07. Its referee (audits, KPI readings,
# predictions, judge) still runs on the game VM and reads ~/a9n9/agent002 there. This box (.101) reaches both, so files go
# through a mirror here, each kind in ONE fixed direction. Called every 2 minutes by scripts/agent002-rakazo.mjs tick.
#
#   agent -> VM    state/**       everything the agent writes (journal, reminders, counters, mail ledger, strategy notes ...)
#   agent -> VM    state/predictions/inbox/*, state/judge/inbox/*    one-shot requests: taken from the agent, handled on the VM
#   VM -> agent    kpi/, predictions/, judge/ and the host's own files inside state/ (HOST_STATE)
#   .101 -> agent  the kit (bin/, node_modules/, SOUL.md, goals.json, game.json, parked.json, affiliates.json) from the mirror build
# The agent's working files (workspace/) and its keys (secrets/) are not copied: they live only in its Rakazo computer.
# Logs the VM's jobs write into state/*.log stay on the VM.
set -u
BOT=cmxcitxisq5vuofwbscnk2e8f
M=/home/ubuntu/a9n9/agent002-mirror
A="botvm:/var/lib/docker/volumes/rakazo_appdata/_data/homes/$BOT/agent002"
V="beatthechefs:a9n9/agent002"
LOG=/home/ubuntu/a9n9/state/agent002-sync.log
RS=(rsync -a --timeout=60 --rsync-path="sudo rsync" -e "ssh -o BatchMode=yes -o ConnectTimeout=10")
# signal-highwater.json and signal-last.txt left this list on 2026-12-09: the wake signal runs inside the agent's computer now (bin/watch)
HOST_STATE=(PAUSED llm-usage-today.json llm-usage.jsonl rakazo-usage.jsonl bsky-audit.jsonl devto-audit.jsonl github-audit.jsonl predictions.jsonl usage-watch-last.json)

exec 9>/tmp/agent002-sync.lock; flock -n 9 || exit 0
fail() { echo "$(date -u +%FT%TZ) FAILED $1" >> "$LOG"; }
mkdir -p "$M/live/state" "$M/host-state" "$M/requests"
ex=(); for f in "${HOST_STATE[@]}"; do ex+=(--exclude="/$f"); done

# 1. one-shot requests: off the agent's computer, onto the VM
"${RS[@]}" --remove-source-files --include='/predictions/' --include='/predictions/inbox/' --include='/predictions/inbox/*.json' --include='/judge/' --include='/judge/inbox/' --include='/judge/inbox/*' --exclude='*' "$A/state/" "$M/requests/" || fail requests-pull
if [ -n "$(find "$M/requests" -type f -print -quit)" ]; then "${RS[@]}" --chown=ubuntu:ubuntu --remove-source-files "$M/requests/" "$V/state/" || fail requests-push; fi
# 2. the agent's own files: agent -> mirror -> VM
"${RS[@]}" "${ex[@]}" --exclude='*.log' --exclude='/predictions/inbox/' --exclude='/judge/inbox/' "$A/state/" "$M/live/state/" || fail state-pull
"${RS[@]}" --chown=ubuntu:ubuntu "${ex[@]}" --exclude='*.log' --exclude='/predictions/inbox/' --exclude='/judge/inbox/' "$M/live/state/" "$V/state/" || fail state-push
# 3. the referee's files: VM -> mirror -> agent
for d in kpi predictions judge; do "${RS[@]}" --delete --exclude='/.email-cache.json' "$V/$d/" "$M/live/$d/" || fail "$d-pull"; "${RS[@]}" --chown=1000:1000 --delete "$M/live/$d/" "$A/$d/" || fail "$d-push"; done
for f in "${HOST_STATE[@]}"; do
  [ "$f" = llm-usage-today.json ] || [ "$f" = rakazo-usage.jsonl ] && continue          # written here by the hub, see 4
  if ssh -o BatchMode=yes -o ConnectTimeout=10 beatthechefs "test -f a9n9/agent002/state/$f"; then "${RS[@]}" "$V/state/$f" "$M/live/state/$f" || fail "host-$f"; else rm -f "$M/live/state/$f"; fi
done
# 4. the hub's own usage files -> VM and agent
for f in llm-usage-today.json rakazo-usage.jsonl; do [ -f "$M/host-state/$f" ] && { cp -p "$M/host-state/$f" "$M/live/state/$f"; "${RS[@]}" --chown=ubuntu:ubuntu "$M/host-state/$f" "$V/state/$f" || fail "usage-$f"; }; done
# host-owned state files -> agent; a file the host removed (a lifted pause) is removed there too
for f in "${HOST_STATE[@]}"; do
  if [ -f "$M/live/state/$f" ]; then "${RS[@]}" --chown=1000:1000 "$M/live/state/$f" "$A/state/$f" || fail "to-agent-$f"
  elif [ "$f" = PAUSED ]; then ssh -o BatchMode=yes -o ConnectTimeout=10 botvm "sudo rm -f /var/lib/docker/volumes/rakazo_appdata/_data/homes/$BOT/agent002/state/PAUSED" || fail "rm PAUSED"; fi
done
# 5. the kit -> agent (checksums, so an edited tool or rule file is put back)
"${RS[@]}" --checksum --chown=1000:1000 "$M/kit/agent002/" "$A/" || fail kit
date -u +%FT%TZ > /home/ubuntu/a9n9/state/agent002-sync.last
