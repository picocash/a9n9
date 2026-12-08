#!/usr/bin/env node
// agent003 (the GenXLinked desk) runs fully inside its Rakazo computer on botvm since 2026-12-08: tools, state, keys and working
// files are in the bot's home. Nothing on a host referees it (the desk on the GenXLinked VM is its only way to the site and
// checks its own token), so this hub is small. One cron line on .101, every 2 minutes:
//   agent003-rakazo.mjs tick     keep the kit in place, keep a copy of its files here, wake it on something new,
//                                and on the half hour record what the thinking cost and stop the day at the cap
//   agent003-rakazo.mjs soul     keep the bot's instructions equal to preface + the kit's SOUL.md (run by tick, hourly)
//   agent003-rakazo.mjs stop | resume | status | usage
// Config: ~/a9n9/state/agent003-rakazo.json (ids, dailyUsdCap; no secrets). Webhook key: secrets/rakazo-webhooks.json.
// Rollback: `stop`, remove the cron line, `hermes cron resume` the six jobs in a9n9-agent003 on the GenXLinked VM.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const REPO = '/home/ubuntu/source/a9n9', S = '/home/ubuntu/a9n9/secrets', M = '/home/ubuntu/a9n9/agent003-mirror';
const CFG_FILE = '/home/ubuntu/a9n9/state/agent003-rakazo.json', LOG = '/home/ubuntu/a9n9/state/agent003-rakazo.log';
const HOST = 'botvm', RAKAZO = 'https://botc.plebai.com';
const cfg = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'));
const A = `${HOST}:/var/lib/docker/volumes/rakazo_appdata/_data/homes/${cfg.botId}/agent003`;
const save = () => fs.writeFileSync(CFG_FILE, JSON.stringify(cfg, null, 1));
const log = (o) => fs.appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), ...o })}\n`);
const ssh = (host, cmd, input) => execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', host, cmd], { input, encoding: 'utf8', timeout: 120000, maxBuffer: 64e6 });
const rsync = (...a) => execFileSync('rsync', ['-a', '--timeout=60', '--rsync-path=sudo rsync', '-e', 'ssh -o BatchMode=yes -o ConnectTimeout=10', ...a], { stdio: 'pipe', timeout: 300000 });
function rpc(steps) {
  const local = path.join(os.tmpdir(), `a3-rpc-${process.pid}.json`), remote = `a9n9-ops/a3-rpc-${process.pid}.json`;
  fs.writeFileSync(local, JSON.stringify(steps));
  try {
    execFileSync('scp', ['-q', '-o', 'BatchMode=yes', local, `${HOST}:${remote}`], { timeout: 60000 });
    const out = JSON.parse(ssh(HOST, `chmod 644 ~/${remote}; bash ~/a9n9-ops/rpc.sh ${cfg.ownerUserId} ${cfg.spaceId} ~/${remote}; rm -f ~/${remote}`));
    if (out.error) throw new Error(String(out.error).slice(0, 300));
    return out;
  } finally { fs.rmSync(local, { force: true }); }
}
const sql = (q) => ssh(HOST, 'docker exec -i rakazo-postgres-1 sh -c \'psql -U $POSTGRES_USER -d $POSTGRES_DB -At -F "\t"\'', q);
const setActive = (on) => rpc(Object.entries(cfg.routines).map(([k, id]) => ({ path: 'routines/update', as: k, input: { routineId: id, active: on }, optional: true })));
const HOST_FILES = ['signal-highwater.json', 'signal-last.txt', 'llm-usage-today.json', 'rakazo-usage.jsonl'];   // written here, not by the agent

function usage() {
  const rows = sql(`select r.id, to_char(r."createdAt" at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'), coalesce(sum(u."costUsd"),0), coalesce(max(u.model),''), coalesce(sum(u."totalTokens"),0) from runs r left join usage_records u on u."runId" = r.id where r."botId"='${cfg.botId}' and r."createdAt" > now() - interval '40 days' group by r.id order by r."createdAt";`)
    .split('\n').filter(Boolean).map((l) => l.split('\t')).map(([run, at, usd, model, tokens]) => ({ at, usd: Math.round(Number(usd) * 1e6) / 1e6, run, model, tokens: Number(tokens) })).filter((x) => x.usd > 0);
  const day = new Date().toISOString().slice(0, 10), today = rows.filter((x) => x.at.slice(0, 10) === day);
  const sum = (a) => Math.round(a.reduce((s, x) => s + x.usd, 0) * 1e4) / 1e4;
  const out = { day, sessions: today.length, usd: sum(today), capUsd: cfg.dailyUsdCap, model: today.at(-1)?.model ?? rows.at(-1)?.model ?? null, totalUsdOnRakazo: sum(rows), since: '2026-12-08', updated: new Date().toISOString(), note: 'thinking on Rakazo, from its own usage record' };
  fs.writeFileSync(`${M}/live/state/llm-usage-today.json`, JSON.stringify(out, null, 1));
  fs.writeFileSync(`${M}/live/state/rakazo-usage.jsonl`, rows.map((x) => JSON.stringify(x)).join('\n') + (rows.length ? '\n' : ''));
  return out;
}

const cmd = process.argv[2];
if (cmd === 'tick') {
  // files: the agent's own state and working files are copied here (a copy, and what the wake signal reads); the kit and the
  // host's own files go to the agent (checksums, so an edited tool is put back)
  try {
    rsync(...HOST_FILES.map((f) => `--exclude=/${f}`), `${A}/state/`, `${M}/live/state/`);
    rsync(`${A}/workspace/`, `${M}/live/workspace/`);
    rsync('--checksum', '--chown=1000:1000', `${M}/kit/agent003/`, `${A}/`);
    for (const f of HOST_FILES.slice(2)) if (fs.existsSync(`${M}/live/state/${f}`)) rsync('--chown=1000:1000', `${M}/live/state/${f}`, `${A}/state/${f}`);
    fs.writeFileSync('/home/ubuntu/a9n9/state/agent003-sync.last', `${new Date().toISOString()}\n`);
  } catch (e) { log({ kind: 'sync-failed', error: String(e.stderr ?? e.message).split('\n')[0].slice(0, 140) }); }
  const min = new Date().getUTCMinutes(), day = new Date().toISOString().slice(0, 10);
  // the day's spend, on the half hour: over the cap the routines are switched off until the next UTC day
  if (min % 30 < 2) {
    try {
      const u = usage();
      if (u.usd > cfg.dailyUsdCap && !cfg.capDay) { setActive(false); cfg.capDay = day; save(); log({ kind: 'cap', usd: u.usd }); }
      else if (cfg.capDay && cfg.capDay !== day) { setActive(true); cfg.capDay = null; save(); log({ kind: 'cap-lifted' }); }
    } catch (e) { log({ kind: 'usage-failed', error: String(e.message).split('\n')[0].slice(0, 120) }); }
  }
  if (min < 2) { try { execFileSync(process.execPath, [process.argv[1], 'soul'], { stdio: 'pipe', timeout: 180000 }); } catch (e) { log({ kind: 'soul-failed', error: String(e.stderr ?? e.message).slice(0, 160) }); } }
  if (cfg.capDay || cfg.stopped) process.exit(0);
  // since 2026-12-09 the wake-up check runs inside the bot's computer as a Rakazo watch routine (bin/watch every 5 minutes);
  // the host only keeps the kit, the copy and the cost cap. wakeInside:false in the config brings the host wake back.
  if (cfg.wakeInside) process.exit(0);
  // wake: one run at a time. While a run of the bot is in progress the signal is not even read, so its news waits for the next tick.
  try { if (sql(`select count(*) from runs where "botId"='${cfg.botId}' and status in ('running','queued','pending');`).trim() !== '0') process.exit(0); } catch { process.exit(0); }
  let signal = '';
  try { signal = execFileSync(process.execPath, [`${REPO}/agent003/scripts-hermes/signal.mjs`], { env: { ...process.env, AGENT_HOME: `${M}/hub` }, encoding: 'utf8', timeout: 120000 }).trim(); }
  catch (e) { log({ kind: 'signal-failed', error: String(e.message).split('\n')[0].slice(0, 120) }); process.exit(0); }
  const hash = crypto.createHash('sha256').update(signal).digest('hex').slice(0, 16);
  if (hash === cfg.signalHash) process.exit(0);
  const was = new Set(String(cfg.signalText ?? '').split('\n')), lines = signal.split('\n').map((l) => l.trim()).filter((l) => l && l !== 'idle');
  const fresh = lines.filter((l) => !was.has(l)).map((l) => l.replace(/[^\x20-\x7e]/g, '').slice(0, 140)).slice(0, 30);
  const before = { signalHash: cfg.signalHash, signalText: cfg.signalText };
  cfg.signalHash = hash; cfg.signalText = signal; save();
  if (!fresh.length) process.exit(0);
  const hook = JSON.parse(fs.readFileSync(`${S}/rakazo-webhooks.json`, 'utf8')).agent003;
  const r = await fetch(`${RAKAZO}/api/v1/bots/${hook.botId}/webhook`, { method: 'POST', headers: { authorization: `Bearer ${hook.key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ event: 'new', note: `New since your last wake (ids and counts only; a reminder line carries your own words; read everything else with your tools):\n${fresh.join('\n')}` }), signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  log({ kind: 'wake', lines: fresh.length, status: r.status, started: Boolean(j.runId), ignored: Boolean(j.ignored) });
  if (!r.ok || j.ignored) { Object.assign(cfg, before); save(); }   // not delivered: try again on the next tick
} else if (cmd === 'usage') { console.log(JSON.stringify(usage()));
} else if (cmd === 'soul') {
  const text = fs.readFileSync(`${REPO}/rakazo/agent003/preface.md`, 'utf8') + fs.readFileSync(`${M}/kit/agent003/SOUL.md`, 'utf8'), hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
  if (hash === cfg.soulHash) process.exit(0);
  if (text.length > 20000) { console.error(`instructions are ${text.length} characters, over Rakazo's 20,000: not sent`); process.exit(1); }
  rpc([{ path: 'bots/update', as: 'u', input: { botId: cfg.botId, instructions: text } }]); cfg.soulHash = hash; save(); log({ kind: 'soul', chars: text.length });
} else if (cmd === 'stop') { setActive(false); cfg.stopped = true; save(); log({ kind: 'stop' });
} else if (cmd === 'resume') { setActive(true); cfg.stopped = false; save(); log({ kind: 'resume' });
} else if (cmd === 'status') {
  console.log(sql(`select name, crons, active, "webhookEnabled", "modelId", to_char("lastRunAt",'MM-DD HH24:MI'), to_char("nextRunAt",'MM-DD HH24:MI') from routines where "botId"='${cfg.botId}' order by "createdAt";`).trim());
} else { console.error('usage: agent003-rakazo.mjs tick | usage | soul | stop | resume | status'); process.exit(2); }
