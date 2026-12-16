#!/usr/bin/env bash
# rotate.sh: when the company on the practice desk is finished (the grader has written score_table.md), load the next one
# from ~/a9n9/bench/queue.txt (one task name a line; the first line is taken and removed). Host cron, every 5 minutes.
# The finished company's records stay in ~/a9n9/bench/state/<task>/ for the host-side match (bench/detail.py).
set -euo pipefail
ROOT=/home/ubuntu/a9n9/bench; HERE=$(cd "$(dirname "$0")" && pwd)
exec 9>"$ROOT/rotate.lock"; flock -n 9 || exit 0
T=$(cat "$ROOT/current-task" 2>/dev/null || true); [ -n "$T" ] || exit 0
[ -f "$ROOT/state/$T/room-out/score_table.md" ] || exit 0
N=$(head -1 "$ROOT/queue.txt" 2>/dev/null || true); [ -n "$N" ] || exit 0
cd "$ROOT"
[ -d "BackOfficeBench/tasks/$N/environment" ] || timeout 900 /home/ubuntu/.local/bin/uvx --from huggingface_hub hf download llamaindex/BackOfficeBench --repo-type dataset --include "tasks/$N/*" --local-dir BackOfficeBench >/dev/null 2>&1
sed -i 1d "$ROOT/queue.txt"
"$HERE/bench.sh" up "$N" >/dev/null 2>&1 && echo "$(date -u +%FT%TZ) $T finished -> $N up" || echo "$(date -u +%FT%TZ) $T finished -> $N FAILED to start"
