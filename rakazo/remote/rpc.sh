#!/bin/bash
# usage: rpc.sh <userId> <spaceId> <steps.json>   (runs on the Rakazo host)
# Opens a 10-minute session for the space owner, runs the steps through the app's own RPC, removes the session.
set -e
USERID=$1; SPACE=$2; STEPS=$3; DIR=$(dirname "$0")
TOK=$(openssl rand -hex 24); SID=ops$(openssl rand -hex 12)
pq() { docker exec rakazo-postgres-1 sh -c "psql -U \$POSTGRES_USER -d \$POSTGRES_DB -Atc \"$1\""; }
pq "insert into session (id,token,\\\"userId\\\",\\\"expiresAt\\\",\\\"createdAt\\\",\\\"updatedAt\\\",\\\"userAgent\\\",\\\"activeOrganizationId\\\") values ('$SID','$TOK','$USERID', now() + interval '10 minutes', now(), now(), 'a9n9-ops (rakazo-agent)', '$SPACE')" >/dev/null
trap 'pq "delete from session where id = '"'"'$SID'"'"'" >/dev/null' EXIT
docker exec -i -e TOK=$TOK -e SPACE=$SPACE -e STEPS="$(base64 -w0 "$STEPS")" rakazo-api-1 node --input-type=module - < "$DIR/rpc.mjs"
