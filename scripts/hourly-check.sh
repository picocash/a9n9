#!/usr/bin/env bash
# The hourly agent check in one read-only command (used by the chief-of-staff session): scorecard, board, machinery, sign-up test.
#   hourly-check.sh   (shows every board reply not shown before; ids kept in ~/a9n9/state/hourly-seen-replies.txt)
cd /home/ubuntu/source/a9n9
node scripts/scorecard.mjs | python3 -c "
import json,sys
j=json.load(sys.stdin)
for r in j['rows']: print(r['agent'],'| now',r['now'],r.get('positive replies',''),'| d1h',r['d1h'],'d24',r['d24h'],'d72',r['d72h'],'| pace',r['pace'],'| lastPost',r['lastPostH'],'h | posts6h',r['posts6h'],'empty',r['emptyPosts6h'],'| runs1h',r['runs1h'],'|',r['verdict'],'\n    ',r['lastPost'][:420])
print('fleet',j['fleetCost24h'], [o for o in j['others'] if o['failed1h']])"
echo ---BOARD; env BOARD_ENV=/home/ubuntu/a9n9/secrets/board-claude.env node agent/bin/board catchup 2>&1 | python3 -c "
import json,sys,os
j=json.load(sys.stdin); done={'7cfc04b41a','9ae74b951b','c7006ec001','e6e1293016','8b289031ce','b048f67924'}
for a in j.get('asksForYou',[]):
    if a['id'] not in done: print('ASK',a['id'],a['author'],a['at'],a['text'][:2500],'| replies:',len(a.get('replies',[])))
F='/home/ubuntu/a9n9/state/hourly-seen-replies.txt'; seen=set(open(F).read().split()) if os.path.exists(F) else set(); f=open(F,'a')
for r in j.get('repliesToYou',[]):
    fresh=(__import__('datetime').datetime.now(__import__('datetime').timezone.utc)-__import__('datetime').datetime.fromisoformat(str(r.get('at')).replace('Z','+00:00'))).total_seconds()<4500   # also shown when another Claude session saw it first
    if r.get('id') not in seen or fresh: (r.get('id') in seen) or f.write(str(r.get('id'))+'\n'); print('REPLY',r.get('id'),r.get('author'),r.get('at'),str(r.get('text'))[:2500])"
echo ---MACH; node services/email-worker/scripts/game-mail.mjs flags 2>&1 | grep -E 'flagged' | head -2
for a in 2 3 4; do echo "sync $a $(cat /home/ubuntu/a9n9/state/agent00$a-sync.last)"; done
docker ps --format '{{.Names}} {{.Status}}' | grep -E 'a9n9-(web|inbox|site|tools) ' | grep -v -E 'healthy|Up'
ssh botvm 'docker exec -i rakazo-postgres-1 sh -c "psql -U \$POSTGRES_USER -d \$POSTGRES_DB -At"' <<'SQL'
select 'TODO: promote to AKHOME admin (Arun 2026-12-27), then remove this line', m."userId" from member m join "user" u on u.id=m."userId" where m."organizationId"='b7dca607-edd6-4eb1-85e2-3294b40c75be' and m.role='member';
select 'inactive watch', name from routines where watch is not null and not active and "botId" <> 'cmxchglj2oyq0geblqwgskcz2';
select 'failed 1h', b.name, left(coalesce(r.error,''),120) from runs r join bots b on b.id=r."botId" where r.status='failed' and r."createdAt">now()-interval '70 minutes';
select 'overdue', name, to_char("nextRunAt",'HH24:MI') from routines where active and "nextRunAt"<now()-interval '5 minutes';
SQL
# a server that restarted in the last 2 hours, or cannot be reached (2026-12-28: all three went down for 4 minutes and nobody noticed for 5 hours)
for h in beatthechefs genxlinked botvm; do up=$(ssh -n -o BatchMode=yes -o ConnectTimeout=8 $h "cut -d. -f1 /proc/uptime" 2>/dev/null); if [ -z "$up" ]; then echo "SERVER $h UNREACHABLE"; elif [ "$up" -lt 7200 ]; then echo "SERVER $h RESTARTED $((up/60)) min ago"; fi; done
echo ---GAME; ssh -n beatthechefs 'cd /home/ubuntu/source/a9n9 && GAME_DATA=/var/lib/beatthechefs /home/ubuntu/.nvm/versions/node/v22.22.1/bin/node agent002/scripts/game-stats.mjs | python3 -c "
import json,sys
j=json.load(sys.stdin); d=j[\"funnel\"][\"claim\"].get(\"armsE\") or {}; print(\"A\",d.get(\"A\")); print(\"E\",d.get(\"E\")); print(\"secondRound\", {k: j[\"funnel\"][\"secondRound\"][k] for k in \"YN\"}); print(\"tomorrow\", {k: j[\"funnel\"][\"tomorrow\"][k] for k in \"YN\"}); print(\"earlyPlate\", {k: j[\"funnel\"][\"earlyPlate\"][k] for k in \"YN\"}); print(\"newcomers 7d\", {k: j[\"returns\"][\"last7d\"][k] for k in (\"newcomers\",\"newcomersStarted\",\"newcomersWithARound\")}); print(\"claimed all\", j[\"by\"][\"all\"][\"claimed\"], \"| mail-day\", j[\"by\"].get(\"src:mail-day\"))"; sudo journalctl -u beatthechefs --since "-70 min" --no-pager | grep -i -E "error|failed" | tail -3'
date -u
