#!/usr/bin/env bash
# bench.sh: run one BackOfficeBench company on this box for agent practice.
#   bench.sh up <task>     build the task's images and start a FRESH desk (the previous desk and its records are removed)
#   bench.sh status        which task is up, and the grader's results so far
#   bench.sh down          stop and remove the desk
# Dataset: ~/a9n9/bench/BackOfficeBench (hf download llamaindex/BackOfficeBench). State: ~/a9n9/bench/state/<task>/.
# The box token is in ~/a9n9/secrets/tools.env (BOX_TOKEN); it is never printed.
set -euo pipefail
ROOT=/home/ubuntu/a9n9/bench; HERE=$(cd "$(dirname "$0")" && pwd); cd "$HERE"
BOX_TOKEN=$(grep -E '^BOX_TOKEN=' /home/ubuntu/a9n9/secrets/tools.env | cut -d= -f2-); export BOX_TOKEN
case "${1:-}" in
  up)
    T=${2:?task name}; ENVD=$ROOT/BackOfficeBench/tasks/$T/environment; [ -d "$ENVD" ] || { echo "no such task: $T"; exit 1; }
    export BOB_TASK=$T BOB_STATE=$ROOT/state/$T; mkdir -p "$BOB_STATE/log" "$BOB_STATE/room-out"
    docker build -q -t "bob-main:$T" "$ENVD" >/dev/null
    docker build -q -t "bob-room:$T" "$ENVD/roomdesk" >/dev/null
    B=$(mktemp -d); cp "$HERE/desk.Dockerfile" "$B/Dockerfile"; cp "$HERE/../services/box/server.mjs" "$B/"
    docker build -q --build-arg "BASE=bob-main:$T" -t "bob-desk:$T" "$B" >/dev/null; rm -rf "$B"
    docker compose -f compose.yml down -v >/dev/null 2>&1 || true
    docker compose -f compose.yml up -d
    echo "$T" > "$ROOT/current-task"; date -u +%FT%TZ > "$BOB_STATE/started-at" ;;
  status)
    T=$(cat "$ROOT/current-task" 2>/dev/null || echo none); echo "task: $T"; docker ps --format '{{.Names}} {{.Status}}' | grep -E '^bob-' || echo "not running"
    ls -la "$ROOT/state/$T/room-out" 2>/dev/null | tail -n +2 | cut -c30-120 ;;
  down) export BOB_TASK=$(cat "$ROOT/current-task") BOB_STATE=$ROOT/state/$(cat "$ROOT/current-task"); docker compose -f compose.yml down -v ;;
  *) sed -n 2,6p "$0" ;;
esac
