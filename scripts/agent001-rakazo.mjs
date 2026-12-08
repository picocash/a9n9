#!/usr/bin/env node
// agent001 runs fully inside its Rakazo computer on botvm since 2026-12-06 (tools, state and keys in the bot's home; files are
// copied to and from this box by scripts/agent001-sync.sh). Everything the host used to do to Hermes for agent001, it does to
// the Rakazo bot through here.
//   agent001-rakazo.mjs wake            cron, every 2 min: when the inbox/board signal changed and is not empty, start the bot's
//                                       respond routine through its webhook (ids only in the note, never message text)
//   agent001-rakazo.mjs usage           cron, every 30 min: what Rakazo charged for the bot's thinking -> state/rakazo-usage.jsonl,
//                                       which ./bin/life charges to the balance
//   agent001-rakazo.mjs pace <minutes>  set how often the work run fires (60 to 1440); called by the life watcher for bin/pace
//   agent001-rakazo.mjs soul            keep the bot's instructions equal to preface + the kit's SOUL.md; called by the life watcher
//   agent001-rakazo.mjs stop            switch every routine off (balance at zero); called by the life watcher
//   agent001-rakazo.mjs status          routines as Rakazo has them
// Config: ~/a9n9/state/agent001-rakazo.json (bot, space, owner and routine ids; no secrets). Webhook key: secrets/rakazo-webhooks.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const HOME = '/home/ubuntu/a9n9/agent001', REPO = '/home/ubuntu/source/a9n9', S = '/home/ubuntu/a9n9/secrets';
const CFG_FILE = '/home/ubuntu/a9n9/state/agent001-rakazo.json', LOG = `${HOME}/state/rakazo.log`;
const HOST = process.env.BOTVM_SSH ?? 'botvm', RAKAZO = 'https://botc.plebai.com';
const cfg = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'));
const save = () => fs.writeFileSync(CFG_FILE, JSON.stringify(cfg, null, 1));
const log = (o) => fs.appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), ...o })}\n`);
const ssh = (cmd, input) => execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', HOST, cmd], { input, encoding: 'utf8', timeout: 120000, maxBuffer: 64e6 });

// The app's own RPC, as the space owner, through the helper that lives on botvm (rakazo/remote/rpc.sh).
function rpc(steps) {
  const local = path.join(os.tmpdir(), `a1-rpc-${process.pid}.json`), remote = `a9n9-ops/a1-rpc-${process.pid}.json`;
  fs.writeFileSync(local, JSON.stringify(steps));
  try {
    execFileSync('scp', ['-q', '-o', 'BatchMode=yes', local, `${HOST}:${remote}`], { timeout: 60000 });
    const out = JSON.parse(ssh(`chmod 644 ~/${remote}; bash ~/a9n9-ops/rpc.sh ${cfg.ownerUserId} ${cfg.spaceId} ~/${remote}; rm -f ~/${remote}`));
    if (out.error) throw new Error(String(out.error).slice(0, 300));
    return out;
  } finally { fs.rmSync(local, { force: true }); }
}
const sql = (q) => ssh('docker exec -i rakazo-postgres-1 sh -c \'psql -U $POSTGRES_USER -d $POSTGRES_DB -At -F "\t"\'', q);
const dead = () => fs.existsSync(`${HOME}/state/DEAD`);

/** minutes between work runs -> cron lines (UTC). A day is the unit: 1440 = once a day at 05:09 (minute 9: one minute after the watch routine's 5-minute check, so the two do not start together), 720 = twice, and so on. */
export function cronFor(minutes) {
  const h = Math.min(24, Math.max(1, Math.round(minutes / 60)));
  if (h >= 24) return ['9 5 * * *'];
  const hours = []; for (let x = 5; x < 5 + 24; x += h) hours.push(x % 24);
  return [`9 ${[...new Set(hours)].sort((a, b) => a - b).join(',')} * * *`];
}

const cmd = process.argv[2];
if (cmd === 'wake') {
  if (dead()) process.exit(0);
  // since 2026-12-09 the wake-up check runs inside the bot's computer as a Rakazo watch routine (bin/watch every 5 minutes); wakeInside:false brings the host wake back
  if (cfg.wakeInside) process.exit(0);
  let signal = '';
  try { signal = execFileSync(process.execPath, [`${REPO}/scripts/agent001-inbox-signal.mjs`], { encoding: 'utf8', timeout: 90000 }).trim(); } catch (e) { signal = `signal-error ${String(e.message).split('\n')[0].slice(0, 60)}`; }
  const hash = crypto.createHash('sha256').update(signal).digest('hex').slice(0, 16);
  if (hash === cfg.signalHash) process.exit(0);
  // an error line alone is not work for the agent; remember it so it does not fire every two minutes, but do not wake
  const lines = signal.split('\n').map((l) => l.trim()).filter((l) => /^[a-z.-]+ [A-Za-z0-9:._@-]{1,120}$/.test(l) && !/-error /.test(l)).slice(0, 30);
  if (!lines.length) { cfg.signalHash = hash; save(); log({ kind: 'signal', lines: 0 }); process.exit(0); }
  // one run at a time: while a run of the bot is in progress (the hourly work run, or an earlier wake), keep the news for the next tick
  // (2026-12-08 17:12Z: a wake started 80 s into the 17:11 work run and both ran on the same files)
  try { if (sql(`select count(*) from runs where "botId"='${cfg.botId}' and status = 'running';`).trim() !== '0') process.exit(0); } catch { process.exit(0); }
  cfg.signalHash = hash; save();
  const hook = JSON.parse(fs.readFileSync(`${S}/rakazo-webhooks.json`, 'utf8')).agent001;
  const r = await fetch(`${RAKAZO}/api/v1/bots/${hook.botId}/webhook`, { method: 'POST', headers: { authorization: `Bearer ${hook.key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ event: 'waiting', note: `Something is waiting for you (types and ids only; read the text with your own tools):\n${lines.join('\n')}` }), signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  log({ kind: 'wake', lines: lines.length, status: r.status, started: Boolean(j.runId), ignored: Boolean(j.ignored) });
  if (!r.ok || j.ignored) { cfg.signalHash = null; save(); }   // not delivered: try again on the next tick
} else if (cmd === 'usage') {
  // one line per run that cost something, rewritten whole each time so a late usage record is never missed or doubled
  const rows = sql(`select r.id, to_char(r."createdAt" at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'), coalesce(sum(u."costUsd"),0), coalesce(max(u.model),''), coalesce(sum(u."totalTokens"),0), coalesce(t.name,'chat') from runs r left join usage_records u on u."runId" = r.id left join routines t on t."threadId" = r."threadId" where r."botId"='${cfg.botId}' group by r.id, t.name order by r."createdAt";`)
    .split('\n').filter(Boolean).map((l) => l.split('\t')).map(([run, at, usd, model, tokens, routine]) => ({ at, usd: Math.round(Number(usd) * 1e6) / 1e6, run, model, tokens: Number(tokens), routine })).filter((x) => x.usd > 0);
  const body = rows.map((x) => JSON.stringify(x)).join('\n') + (rows.length ? '\n' : '');
  const file = `${HOME}/state/rakazo-usage.jsonl`; let was = ''; try { was = fs.readFileSync(file, 'utf8'); } catch { /* first time */ }
  if (was !== body) { fs.writeFileSync(`${file}.tmp`, body); fs.renameSync(`${file}.tmp`, file); }
  console.log(JSON.stringify({ runs: rows.length, usd: Math.round(rows.reduce((a, x) => a + x.usd, 0) * 1e4) / 1e4 }));
} else if (cmd === 'pace') {
  const m = Math.round(Number(process.argv[3])); if (!(m >= 60 && m <= 1440)) { console.error('minutes between 60 and 1440'); process.exit(2); }
  const crons = cronFor(m);
  rpc([{ path: 'routines/update', as: 'r', input: { routineId: cfg.routines.live, crons, timezone: 'UTC' } }]);
  fs.writeFileSync(`${HOME}/state/pace-current.json`, JSON.stringify({ at: new Date().toISOString(), minutes: m, cron: crons[0], display: `every ${m}m` }));
  log({ kind: 'pace', minutes: m, cron: crons[0] });
} else if (cmd === 'soul') {
  const soul = fs.readFileSync(`${HOME}/SOUL.md`, 'utf8'); if (soul.length < 500) process.exit(0);
  const text = fs.readFileSync(`${REPO}/rakazo/agent001/preface.md`, 'utf8') + soul.replaceAll('/home/ubuntu/a9n9/agent001', '/home/rakazo/agent001'), hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
  if (hash === cfg.soulHash) process.exit(0);
  if (text.length > 20000) { console.error(new Date().toISOString(), `instructions are ${text.length} characters, over Rakazo's 20,000: not sent`); process.exit(1); }
  rpc([{ path: 'bots/update', as: 'u', input: { botId: cfg.botId, instructions: text } }]);
  cfg.soulHash = hash; save(); log({ kind: 'soul', chars: text.length });
} else if (cmd === 'stop') {
  rpc(Object.entries(cfg.routines).map(([k, id]) => ({ path: 'routines/update', as: k, input: { routineId: id, active: false }, optional: true })));
  log({ kind: 'stop' });
} else if (cmd === 'status') {
  console.log(sql(`select name, crons, timezone, active, "webhookEnabled", "modelId", to_char("lastRunAt",'MM-DD HH24:MI'), to_char("nextRunAt",'MM-DD HH24:MI') from routines where "botId"='${cfg.botId}' order by "createdAt";`).trim());
} else { console.error('usage: agent001-rakazo.mjs wake | usage | pace <minutes> | soul | stop | status'); process.exit(2); }
