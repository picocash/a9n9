#!/usr/bin/env bash
# practice-pace.sh <cron>: set the schedule of agent005's practice routine, e.g. '33 */2 * * *' (normal) or '13,33,53 * * * *'.
set -euo pipefail
J=$(mktemp); printf '[{"path":"routines/update","as":"r","input":{"routineId":"cmxp187af017r07mslb3t766n","crons":["%s"],"timezone":"UTC"}}]' "$1" > "$J"
scp -q "$J" botvm:/tmp/pace.json; rm -f "$J"
ssh -n botvm '~/a9n9-ops/rpc.sh DncLXuwqTcbfcVATiT74ezwq5MNktIl0 4d91ea01-fb37-4b4a-9af7-4c49b39dd151 /tmp/pace.json >/dev/null; rm -f /tmp/pace.json'
ssh -n botvm 'docker exec rakazo-postgres-1 sh -c "psql -U \$POSTGRES_USER -d \$POSTGRES_DB -Atc \"select crons from routines where id='"'"'cmxp187af017r07mslb3t766n'"'"'\""'
