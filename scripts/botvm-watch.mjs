#!/usr/bin/env node
// botvm-watch: an outside check of the Rakazo instance on botvm, from this box. Cron: every 10 minutes.
// Checks: the five stack containers are up and healthy, the UI answers, disk and memory, runs that failed in the last hour,
// runs stuck running (> 90 min) or waiting on a person (> 60 min), bots with an active HOURLY routine that have not finished a run
// in 3 hours, and that last night's backup exists. Speaks only when the set of problems CHANGES: one SMS to the operator
// when something breaks, one when everything is fine again. State and log: ~/a9n9/state/botvm-watch.*
//   botvm-watch.mjs            normal run
//   botvm-watch.mjs --print    check and print, tell nobody, keep no state
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const HOST = process.env.BOTVM_SSH ?? 'botvm', UI = 'https://botc.plebai.com/';
const STATE = '/home/ubuntu/a9n9/state/botvm-watch.json', LOG = '/home/ubuntu/a9n9/state/botvm-watch.log';
// Buzz channel id and the operator's key for the mention live outside the repo: ~/a9n9/secrets/buzz-team.json {team, operator}.
const { team: TEAM, operator: OPERATOR } = (() => { try { return JSON.parse(fs.readFileSync('/home/ubuntu/a9n9/secrets/buzz-team.json', 'utf8')); } catch { return {}; } })();
const NEED = ['rakazo-api-1', 'rakazo-worker-1', 'rakazo-web-1', 'rakazo-supervisor-1', 'rakazo-postgres-1'];
const print = process.argv.includes('--print');
const problems = [];

const REMOTE = `
docker ps -a --format '{{.Names}}|{{.State}}|{{.Status}}' | grep -E '^rakazo-(api|worker|web|supervisor|postgres)-1' | sed 's/^/C|/'
echo "D|$(df --output=pcent / | tail -1 | tr -dc 0-9)"
echo "M|$(free -m | awk 'NR==2{print int($7*100/$2)}')"
docker exec -i rakazo-postgres-1 sh -c 'psql -U $POSTGRES_USER -d $POSTGRES_DB -At' <<'SQL' | sed 's/^/Q|/'
select 'failed', b.name, count(*) from runs r join bots b on b.id = r."botId" where r.status = 'failed' and r."createdAt" > now() - interval '1 hour' group by 2;
select 'stuck', b.name, count(*) from runs r join bots b on b.id = r."botId" where r.status = 'running' and r."startedAt" < now() - interval '90 minutes' group by 2;
select 'waiting', b.name, count(*) from runs r join bots b on b.id = r."botId" where r.status = 'waiting_input' and r."createdAt" > now() - interval '1 day' and r."updatedAt" < now() - interval '60 minutes' group by 2;
select 'quiet', b.name, coalesce(to_char(max(r."completedAt"), 'MM-DD HH24:MI'), 'never') from bots b join routines t on t."botId" = b.id and t.active and exists (select 1 from unnest(t.crons) c where c ~ '^[0-9,*/]+ [*] [*] [*] [*]$') left join runs r on r."botId" = b.id and r.status = 'completed' where b."archivedAt" is null group by b.id, b.name having coalesce(max(r."completedAt"), b."createdAt") < now() - interval '3 hours';
SQL
`;

let out = '';
try { out = execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', HOST, 'bash -s'], { input: REMOTE, encoding: 'utf8', timeout: 60000 }); }
catch (e) { problems.push(`botvm not reachable over ssh (${String(e.message).split('\n')[0].slice(0, 80)})`); }

if (out) {
  const lines = out.split('\n').filter(Boolean), cont = Object.fromEntries(lines.filter((l) => l.startsWith('C|')).map((l) => { const [, n, st, status] = l.split('|'); return [n, { st, status }]; }));
  for (const n of NEED) { const c = cont[n]; if (!c) problems.push(`${n} is missing`); else if (c.st !== 'running') problems.push(`${n} is ${c.st}`); else if (/unhealthy/.test(c.status)) problems.push(`${n} is unhealthy`); }
  const disk = Number(lines.find((l) => l.startsWith('D|'))?.slice(2)), memFree = Number(lines.find((l) => l.startsWith('M|'))?.slice(2));
  if (disk >= 85) problems.push(`disk ${disk}% full`);
  if (memFree <= 10) problems.push(`only ${memFree}% memory free`);
  for (const l of lines.filter((x) => x.startsWith('Q|'))) {
    const [, kind, bot, v] = l.split('|');
    if (kind === 'failed') problems.push(`${bot}: ${v} failed run(s) in the last hour`);
    if (kind === 'stuck') problems.push(`${bot}: a run has been running for over 90 minutes`);
    if (kind === 'waiting') problems.push(`${bot}: a run is waiting on a person for over an hour`);
    if (kind === 'quiet') problems.push(`${bot}: no finished run in 3 hours (last ${v})`);
  }
}
try { const r = await fetch(UI, { signal: AbortSignal.timeout(10000) }); if (r.status !== 200) problems.push(`UI answers ${r.status}`); } catch { problems.push('UI does not answer'); }
try {
  const last = fs.readFileSync('/home/ubuntu/a9n9/state/botvm-backup.log', 'utf8').trim().split('\n').pop() ?? '';
  const age = (Date.now() - Date.parse(last.slice(0, 20))) / 3600000;
  if (/FAILED/.test(last)) problems.push('last backup failed'); else if (!(age < 26)) problems.push(`no backup in ${Math.round(age)} hours`);
} catch { problems.push('no backup log'); }

problems.sort();
if (print) { console.log(problems.length ? problems.join('\n') : 'all fine'); process.exit(0); }
const prev = (() => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return { problems: [] }; } })();
const key = problems.map((p) => p.replace(/\d+ failed/, 'N failed').replace(/\(last .*\)/, '').replace(/in \d+ hours/, '')).join('; ');
fs.appendFileSync(LOG, `${new Date().toISOString()} ${problems.length ? problems.join('; ') : 'ok'}\n`);
if (key !== (prev.key ?? '')) {
  const text = problems.length ? `botvm watch: ${problems.join('; ')}.` : 'botvm watch: all fine again.';
  let told = false;
  // Since 2026-12-08 (Arun: off Buzz, "rakazo health alerts should be setup as SMS alerts") the line goes out as an SMS through the
  // same alert service his market monitors use (token in ~/a9n9/secrets/sms-alert.env; the service knows the phone, this box does not).
  try {
    const tok = (fs.readFileSync('/home/ubuntu/a9n9/secrets/sms-alert.env', 'utf8').match(/^SMS_API_TOKEN=(.+)$/m) ?? [])[1]?.trim().replace(/^["']|["']$/g, '');
    if (!tok) throw new Error('no SMS_API_TOKEN');
    const r = await fetch('https://apitest.adakon.live/v1/sendsms', { method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' },
      // the service only delivers the marking Arun's monitors use: a test with alertid RAKAZO_HEALTH / type info was accepted but never arrived; APIM2 / critical arrived (2026-12-08)
      body: JSON.stringify({ alerttitle: problems.length ? 'Rakazo: problem' : 'Rakazo: all fine again', alertbody: text.slice(0, 600), alerttype: 'critical', alertid: 'APIM2' }), signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`); told = true;
  } catch (e) { fs.appendFileSync(LOG, `${new Date().toISOString()} could not send the SMS: ${String(e.message).split('\n')[0].slice(0, 120)}\n`); }
  if (told) fs.writeFileSync(STATE, JSON.stringify({ key, problems, at: new Date().toISOString() }));
} else if (!prev.at) fs.writeFileSync(STATE, JSON.stringify({ key, problems, at: new Date().toISOString() }));
