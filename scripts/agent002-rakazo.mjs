#!/usr/bin/env node
// agent002 runs fully inside its Rakazo computer on botvm since 2026-12-07 (tools, state, keys and working files in the bot's
// home). Its referee stays where it was, on the game VM (audits, KPI readings, predictions, judge). This is the hub between
// them, on .101, the one box that can reach both. One cron line, every 2 minutes:
//   agent002-rakazo.mjs tick     copy files each way (agent002-sync.sh), apply a pause or a lifted pause, wake on something new,
//                                and on the half hour record what the thinking cost and stop the day at the cap
//   agent002-rakazo.mjs soul     keep the bot's instructions equal to preface + the kit's SOUL.md (run by tick, hourly)
//   agent002-rakazo.mjs stop | resume | status | usage
// Config: ~/a9n9/state/agent002-rakazo.json (ids, dailyUsdCap; no secrets). Webhook key: secrets/rakazo-webhooks.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const REPO = '/home/ubuntu/source/a9n9', S = '/home/ubuntu/a9n9/secrets', M = '/home/ubuntu/a9n9/agent002-mirror';
const CFG_FILE = '/home/ubuntu/a9n9/state/agent002-rakazo.json', LOG = '/home/ubuntu/a9n9/state/agent002-rakazo.log';
const HOST = 'botvm', VM = 'beatthechefs', RAKAZO = 'https://botc.plebai.com', VM_NODE = '/home/ubuntu/.nvm/versions/node/v22.22.1/bin/node';
const cfg = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'));
const save = () => fs.writeFileSync(CFG_FILE, JSON.stringify(cfg, null, 1));
const log = (o) => fs.appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), ...o })}\n`);
const ssh = (host, cmd, input) => execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', host, cmd], { input, encoding: 'utf8', timeout: 120000, maxBuffer: 64e6 });
function rpc(steps) {
  const local = path.join(os.tmpdir(), `a2-rpc-${process.pid}.json`), remote = `a9n9-ops/a2-rpc-${process.pid}.json`;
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
const pausedFile = `${M}/live/state/PAUSED`;

function usage() {
  const rows = sql(`select r.id, to_char(r."createdAt" at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'), coalesce(sum(u."costUsd"),0), coalesce(max(u.model),''), coalesce(sum(u."totalTokens"),0) from runs r left join usage_records u on u."runId" = r.id where r."botId"='${cfg.botId}' and r."createdAt" > now() - interval '40 days' group by r.id order by r."createdAt";`)
    .split('\n').filter(Boolean).map((l) => l.split('\t')).map(([run, at, usd, model, tokens]) => ({ at, usd: Math.round(Number(usd) * 1e6) / 1e6, run, model, tokens: Number(tokens) })).filter((x) => x.usd > 0);
  const day = new Date().toISOString().slice(0, 10), today = rows.filter((x) => x.at.slice(0, 10) === day);
  const sum = (a) => Math.round(a.reduce((s, x) => s + x.usd, 0) * 1e4) / 1e4;
  const out = { day, sessions: today.length, usd: sum(today), capUsd: cfg.dailyUsdCap, model: today.at(-1)?.model ?? rows.at(-1)?.model ?? null, totalUsdOnRakazo: sum(rows), since: '2026-12-07', updated: new Date().toISOString(), note: 'thinking on Rakazo, from its own usage record; the Hermes total up to 2026-12-07 was $20.23' };
  fs.mkdirSync(`${M}/host-state`, { recursive: true });
  fs.writeFileSync(`${M}/host-state/llm-usage-today.json`, JSON.stringify(out, null, 1));
  fs.writeFileSync(`${M}/host-state/rakazo-usage.jsonl`, rows.map((x) => JSON.stringify(x)).join('\n') + (rows.length ? '\n' : ''));
  return out;
}

const cmd = process.argv[2];
if (cmd === 'tick') {
  try { execFileSync('bash', [`${REPO}/scripts/agent002-sync.sh`], { stdio: 'pipe', timeout: 600000 }); } catch (e) { log({ kind: 'sync-failed', error: String(e.message).split('\n')[0].slice(0, 120) }); }
  const min = new Date().getUTCMinutes();
  // the day's spend, on the half hour: over the cap the day is over (the audits' pause file is the same switch)
  if (min % 30 < 2) { try { const u = usage(); if (u.usd > cfg.dailyUsdCap && !fs.existsSync(pausedFile)) { ssh(VM, `printf %s ${JSON.stringify(`daily model spend $${u.usd.toFixed(2)} passed the $${cfg.dailyUsdCap} cap on ${u.day}; resumes tomorrow`)} > ~/a9n9/agent002/state/PAUSED`); log({ kind: 'cap', usd: u.usd }); } else if (fs.existsSync(pausedFile) && /daily model spend/.test(fs.readFileSync(pausedFile, 'utf8')) && !fs.readFileSync(pausedFile, 'utf8').includes(u.day)) { ssh(VM, 'rm -f ~/a9n9/agent002/state/PAUSED'); log({ kind: 'cap-lifted' }); } } catch (e) { log({ kind: 'usage-failed', error: String(e.message).split('\n')[0].slice(0, 120) }); } }
  if (min < 2) { try { execFileSync(process.execPath, [process.argv[1], 'soul'], { stdio: 'pipe', timeout: 180000 }); } catch (e) { log({ kind: 'soul-failed', error: String(e.stderr ?? e.message).slice(0, 160) }); } }
  // a pause written by an audit or the cap (state/PAUSED on the game VM, mirrored here) switches the routines off; removing it switches them on
  const paused = fs.existsSync(pausedFile);
  if (paused !== Boolean(cfg.paused)) { try { setActive(!paused); cfg.paused = paused; save(); log({ kind: paused ? 'paused' : 'resumed' }); } catch (e) { log({ kind: 'pause-failed', error: String(e.message).slice(0, 160) }); } }
  if (paused) process.exit(0);
  // since 2026-12-09 the wake-up check runs inside the bot's computer as a Rakazo watch routine (bin/watch every 5 minutes); wakeInside:false brings the host wake back
  if (cfg.wakeInside) process.exit(0);
  // wake: the signal script decides what is new; while a run of the bot is in progress it holds its output, so one wake at a time
  let busy = '0'; try { busy = sql(`select count(*) from runs where "botId"='${cfg.botId}' and status in ('running','queued','pending');`).trim() === '0' ? '0' : '1'; } catch { busy = '1'; }
  let signal = ''; try { signal = ssh(VM, `cd ~/source/a9n9/agent002 && RUN_BUSY=${busy} ${VM_NODE} scripts/events-signal.mjs`).trim(); } catch (e) { log({ kind: 'signal-failed', error: String(e.message).split('\n')[0].slice(0, 120) }); process.exit(0); }
  const hash = crypto.createHash('sha256').update(signal).digest('hex').slice(0, 16);
  if (hash === cfg.signalHash || busy === '1') process.exit(0);
  const was = new Set(String(cfg.signalText ?? '').split('\n')), lines = signal.split('\n').map((l) => l.trim()).filter((l) => l && l !== 'idle');
  const fresh = lines.filter((l) => !was.has(l)).map((l) => l.replace(/[^\x20-\x7e]/g, '').slice(0, 140)).slice(0, 30);
  cfg.signalHash = hash; cfg.signalText = signal; save();
  if (!fresh.length) process.exit(0);
  const hook = JSON.parse(fs.readFileSync(`${S}/rakazo-webhooks.json`, 'utf8')).agent002;
  const r = await fetch(`${RAKAZO}/api/v1/bots/${hook.botId}/webhook`, { method: 'POST', headers: { authorization: `Bearer ${hook.key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ event: 'new', note: `New since your last wake (ids and counts only; a reminder line carries your own words; read everything else with your tools):\n${fresh.join('\n')}` }), signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  log({ kind: 'wake', lines: fresh.length, status: r.status, started: Boolean(j.runId), ignored: Boolean(j.ignored) });
  if (!r.ok || j.ignored) { cfg.signalHash = null; cfg.signalText = [...was].join('\n'); save(); }
} else if (cmd === 'usage') { console.log(JSON.stringify(usage()));
} else if (cmd === 'soul') {
  const text = fs.readFileSync(`${REPO}/rakazo/agent002/preface.md`, 'utf8') + fs.readFileSync(`${M}/kit/agent002/SOUL.md`, 'utf8'), hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
  if (hash === cfg.soulHash) process.exit(0);
  if (text.length > 20000) { console.error(`instructions are ${text.length} characters, over Rakazo's 20,000: not sent`); process.exit(1); }
  rpc([{ path: 'bots/update', as: 'u', input: { botId: cfg.botId, instructions: text } }]); cfg.soulHash = hash; save(); log({ kind: 'soul', chars: text.length });
} else if (cmd === 'stop') { setActive(false); log({ kind: 'stop' });
} else if (cmd === 'resume') { setActive(true); log({ kind: 'resume' });
} else if (cmd === 'status') {
  console.log(sql(`select name, crons, active, "webhookEnabled", "modelId", to_char("lastRunAt",'MM-DD HH24:MI'), to_char("nextRunAt",'MM-DD HH24:MI') from routines where "botId"='${cfg.botId}' order by "createdAt";`).trim());
} else { console.error('usage: agent002-rakazo.mjs tick | usage | soul | stop | resume | status'); process.exit(2); }
