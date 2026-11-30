#!/usr/bin/env node
// Mail bridge: a9n9 Email Worker -> the Rakazo instance on botvm, so every Rakazo bot has <name>@a9n9.net.
// Rakazo runs no mail server; it takes each raw message at POST /api/v1/email/inbound?to=<address> (docs/self-host-inbound-email.md).
// Our Worker already keeps every raw message, so this host fetches it and hands it over on the LAN. Nothing new is public.
//
//   rakazo-mail-bridge.mjs deliver   (cron, every minute)  hand over mail that arrived since the last run
//   rakazo-mail-bridge.mjs sync      (cron, every 10 min)  one Cloudflare routing rule per address a bot has claimed in Rakazo
//   rakazo-mail-bridge.mjs status
//
// Mail to the Hermes agents (agent001..004) and to hire@ is never handed over. Rakazo itself drops mail to an address no bot claimed.
// Strangers' mail never starts a Rakazo bot (only its owner's own mail does), so after a hand-over the bridge may also start the
// bot through its webhook with a fixed body (no text from the message). That needs the bot's webhook key in
// ~/a9n9/secrets/rakazo-webhooks.json ({"<name>": {"botId", "key"}}; issue one on botvm with
// `docker exec rakazo-api-1 node dist/cli/admin.js bot webhook-key <bot-id>`) and a routine on the bot with the webhook
// trigger on; without them the mail waits in the bot's inbox until its next run.
// Secrets are read from ~/a9n9/secrets and never printed.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const S = '/home/ubuntu/a9n9/secrets', STATE = '/home/ubuntu/a9n9/state/rakazo-bridge';
const DOMAIN = 'a9n9.net', RAKAZO = 'https://botc.plebai.com', WORKER_NAME = 'a9n9-email';
const NEVER = new Set(['agent001', 'agent002', 'agent003', 'agent004', 'hire']);
fs.mkdirSync(STATE, { recursive: true });
const envOf = (f) => { try { return Object.fromEntries(fs.readFileSync(`${S}/${f}`, 'utf8').split('\n').filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')]; })); } catch { return {}; } };
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(`${STATE}/${f}`, 'utf8')); } catch { return d; } };
const wr = (f, v) => { fs.writeFileSync(`${STATE}/${f}.tmp`, JSON.stringify(v, null, 1)); fs.renameSync(`${STATE}/${f}.tmp`, `${STATE}/${f}`); };
const log = (o) => fs.appendFileSync(`${STATE}/bridge.log`, `${new Date().toISOString()} ${JSON.stringify(o)}\n`);
const local = (addr) => String(addr || '').toLowerCase().match(/^([a-z0-9._+-]+)@a9n9\.net$/)?.[1] ?? null;

async function deliver() {
  const url = fs.readFileSync(`${S}/email-worker.url`, 'utf8').trim(), tok = envOf('email.env').EMAIL_API_TOKEN;
  const secret = fs.readFileSync(`${S}/rakazo-inbound.secret`, 'utf8').trim();
  const H = { authorization: `Bearer ${tok}` };
  const st = rd('delivered.json', null);
  const j = await (await fetch(`${url}/v1/mail?limit=100`, { headers: H })).json();
  const mail = (j.mail ?? []).filter((m) => { const n = local(m.envelope_to); return n && !NEVER.has(n); });
  if (!st) { wr('delivered.json', { since: new Date().toISOString(), ids: mail.map((m) => m.id) }); log({ kind: 'start', skippedOld: mail.length }); return; }
  const seen = new Set(st.ids); let n = 0;
  for (const m of mail.reverse()) {
    if (seen.has(m.id) || m.received_at < st.since) continue;
    const raw = await fetch(`${url}/v1/mail/${m.id}/raw`, { headers: H });
    if (!raw.ok) { log({ kind: 'raw-failed', id: m.id, status: raw.status }); continue; }
    const r = await fetch(`${RAKAZO}/api/v1/email/inbound?to=${encodeURIComponent(m.envelope_to)}`, { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'message/rfc822' }, body: Buffer.from(await raw.arrayBuffer()) });
    if (r.status === 200 || r.status === 413) { seen.add(m.id); n++; log({ kind: 'delivered', id: m.id, to: local(m.envelope_to), status: r.status, woke: r.status === 200 ? await wake(local(m.envelope_to)) : 'too-large' }); }
    else log({ kind: 'retry-later', id: m.id, status: r.status });   // any other answer is temporary: try again next minute
  }
  wr('delivered.json', { since: st.since, ids: [...seen].slice(-3000) });
  if (n) console.log(`delivered ${n}`);
}

// Start the bot whose address got mail, through its own webhook (POST /api/v1/bots/<id>/webhook). Rakazo then runs the
// bot's active routines that have the webhook trigger on. The body is fixed: nothing from the message goes into it.
async function wake(name) {
  let hook; try { hook = JSON.parse(fs.readFileSync(`${S}/rakazo-webhooks.json`, 'utf8'))[name]; } catch { /* none */ }
  if (!hook?.key) return 'no-webhook-key';
  try {
    const r = await fetch(`${RAKAZO}/api/v1/bots/${hook.botId}/webhook`, { method: 'POST', headers: { authorization: `Bearer ${hook.key}`, 'content-type': 'application/json' }, body: JSON.stringify({ event: 'new_email', note: 'A new email has arrived at your own address. Read your inbox.' }) });
    const j = await r.json().catch(() => ({}));
    return r.ok ? (j.ignored ? 'no-webhook-routine' : 'run-started') : `refused-${r.status}`;
  } catch { return 'wake-error'; }
}

// One routing rule per claimed address, so only real bot addresses ever receive mail on a9n9.net.
async function sync() {
  const out = execFileSync('ssh', ['-n', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', 'botvm', `docker exec rakazo-postgres-1 sh -c 'psql -U $POSTGRES_USER -d $POSTGRES_DB -Atc "select a.name, b.id, b.name from bot_email_addresses a join bots b on b.id = a.\\"botId\\" where b.\\"archivedAt\\" is null"'`], { encoding: 'utf8', timeout: 30000 });
  const claimed = {}; for (const l of out.split('\n').filter(Boolean)) { const [name, id, bot] = l.split('|'); if (/^[a-z0-9._-]{1,64}$/.test(name)) claimed[name] = { id, bot }; }
  wr('addresses.json', claimed);
  const cf = envOf('cloudflare.env'); const CH = { authorization: `Bearer ${cf.CLOUDFLARE_API_TOKEN}`, 'content-type': 'application/json' }, API = 'https://api.cloudflare.com/client/v4';
  const zone = (await (await fetch(`${API}/zones?name=${DOMAIN}`, { headers: CH })).json()).result?.[0]?.id; if (!zone) throw new Error('zone not found');
  const rules = (await (await fetch(`${API}/zones/${zone}/email/routing/rules?per_page=50`, { headers: CH })).json()).result ?? [];
  const have = new Set(rules.flatMap((r) => (r.matchers ?? []).map((m) => String(m.value || '').toLowerCase())));
  for (const name of Object.keys(claimed)) {
    const addr = `${name}@${DOMAIN}`; if (NEVER.has(name) || have.has(addr)) continue;
    const r = await fetch(`${API}/zones/${zone}/email/routing/rules`, { method: 'POST', headers: CH, body: JSON.stringify({ name: `${name} (Rakazo bot) to ${WORKER_NAME}`, enabled: true, matchers: [{ type: 'literal', field: 'to', value: addr }], actions: [{ type: 'worker', value: [WORKER_NAME] }] }) });
    log({ kind: 'rule', name, ok: r.ok, status: r.status }); console.log(`rule ${name} ${r.status}`);
  }
}

const cmd = process.argv[2];
try {
  if (cmd === 'deliver') await deliver();
  else if (cmd === 'sync') await sync();
  else if (cmd === 'status') console.log(JSON.stringify({ addresses: rd('addresses.json', {}), delivered: rd('delivered.json', { ids: [] }).ids.length, since: rd('delivered.json', {}).since ?? null, webhooks: (() => { try { return Object.keys(JSON.parse(fs.readFileSync(`${S}/rakazo-webhooks.json`, 'utf8'))); } catch { return []; } })() }, null, 1));
  else { console.error('commands: deliver | sync | status'); process.exit(2); }
} catch (e) { log({ kind: 'error', cmd, error: String(e.message || e).slice(0, 200) }); console.error(String(e.message || e).slice(0, 200)); process.exit(1); }
