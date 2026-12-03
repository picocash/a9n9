#!/usr/bin/env bash
# join-steps: count the sign-in code steps of the join box from Ghost's own request log (method, path, status; no address,
# no IP) and write them per day to the poll service's data folder, where /gxl-api/stats and the desk read them.
#   code_sent  = POST /members/api/send-magic-link/ answered 2xx
#   code_ok    = POST /members/api/verify-otc/      answered 2xx
#   subscribed = PUT  /members/api/member/          answered 2xx
# Runs on the site VM from cron every 10 minutes. Days already in the file are recounted while they are still in the log
# window (72 h) and kept as they are afterwards.
set -euo pipefail
OUT=${JOIN_STEPS_OUT:-$HOME/genxlinked/poll/data/funnel/ghost-steps.json}
mkdir -p "$(dirname "$OUT")"
docker logs --since 72h ghost 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | python3 -c '
import sys, re, json, os
out = sys.argv[1]
try: data = json.load(open(out))
except Exception: data = {}
pat = re.compile(r"^\[(\d{4}-\d\d-\d\d) [\d:]+\] \w+ \"(POST|PUT) (/members/api/(?:send-magic-link|verify-otc|member)/?)[^\"]*\" (\d{3})")
key = {"send-magic-link": "code_sent", "verify-otc": "code_ok", "member": "subscribed"}
seen = {}
for line in sys.stdin:
    m = pat.match(line)
    if not m: continue
    day, method, path, status = m.groups()
    name = path.rstrip("/").rsplit("/", 1)[-1]
    if name == "member" and method != "PUT": continue
    if name != "member" and method != "POST": continue
    d = seen.setdefault(day, {"code_sent": 0, "code_ok": 0, "subscribed": 0})
    if status.startswith("2"): d[key[name]] += 1
import datetime
window = {(datetime.datetime.utcnow() - datetime.timedelta(hours=h)).strftime("%Y-%m-%d") for h in (0, 24, 48)}
for day in window: data[day] = seen.get(day, {"code_sent": 0, "code_ok": 0, "subscribed": 0})
tmp = out + ".tmp"; json.dump(dict(sorted(data.items())[-120:]), open(tmp, "w"), indent=1); os.replace(tmp, out)
' "$OUT"
