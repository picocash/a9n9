// agent002's event monitor for its "events" routine. The hub runs it every 2 minutes and wakes agent002 only when the output CHANGES,
// so a quiet minute costs no model call. Since 2026-11-22 (Arun: event-based runs, but frequent) it reports:
//   mail <id> · board-ask <id> · board-reply <id>   something written to agent002
//   reminder <id> <what>                            a reminder agent002 set with bin/remind came due
//   monitor <monitor_id> <events>                   a Parallel monitor found something new for agent002
//   newcomers <n> · heard <n>                       a new first-time player, a new "where did you hear" answer
// Counters are high-water marks (a rolling window that drops never lowers them), and an item that goes AWAY never wakes the
// agent: when nothing is new, the previous output is repeated unchanged. Only a NEW line wakes it.
import fs from 'node:fs';
// Since 2026-12-07 agent002 runs on Rakazo: this runs on the game VM's host (cron of the hub on .101, over ssh), on the copy of the
// agent's state that the sync job keeps here. RUN_BUSY=1 is passed while a Rakazo run of the agent is in progress.
const HOME = process.env.AGENT002_ROOT || '/home/ubuntu/a9n9/agent002', STATE = `${HOME}/state`;
const kv = (f) => Object.fromEntries(fs.readFileSync(f, 'utf8').split('\n').filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim()]; }));
const rd = (f, fb) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fb; } };
const lines = [];
const t = (ms = 15000) => AbortSignal.timeout(ms);

// 1. mail and board
try {
  const e = kv(`${HOME}/secrets/mail.env`);
  const r = await fetch(`${e.MAIL_URL}/v1/agent/mail`, { headers: { authorization: `Bearer ${e.MAIL_KEY}` }, signal: t() });
  const j = await r.json();
  if (r.ok) for (const m of j.mail ?? []) lines.push(`mail ${m.id}`);
} catch { /* a failed check is not an event */ }
try {
  const b = kv(`${HOME}/secrets/board.env`);
  const a = await (await fetch(`${b.BOARD_URL}/v1/board/attention`, { headers: { authorization: `Bearer ${b.BOARD_KEY}` }, signal: t() })).json();
  for (const p of a.asks ?? []) lines.push(`board-ask ${p.id}`);
  for (const p of a.replies ?? []) lines.push(`board-reply ${p.id}`);
} catch { /* idem */ }

// 2. reminders the agent set (bin/remind)
const now = Date.now();
for (const r of rd(`${STATE}/reminders.json`, [])) if (!r.done && Date.parse(r.at) <= now) lines.push(`reminder ${r.id} ${String(r.what).replace(/\s+/g, ' ').slice(0, 80)}`);

// 3. Parallel monitors (events are free to read)
const TOOLS = process.env.TOOLS_URL ?? 'https://tools.a9n9.net';
for (const m of rd(`${STATE}/parallel-monitors.json`, []).filter((x) => x.active !== false).slice(0, 5)) {
  try {
    const j = await (await fetch(`${TOOLS}/v1/monitor/${m.monitor_id}/events`, { signal: t(10000) })).json();
    const n = (j.events ?? []).filter((e) => !['completion', 'error'].includes(e.event_type ?? e.type)).length;
    if (n) lines.push(`monitor ${m.monitor_id} ${n}`);
  } catch { /* idem */ }
}

// 4. outcome counters, as high-water marks
const HW = `${STATE}/signal-highwater.json`, hw = rd(HW, {});
const mark = (k, v) => { if (typeof v === 'number' && v > (hw[k] ?? 0)) hw[k] = v; };
{                                                                   // game newcomers and survey answers (the host collects them hourly)
  try {
    const rows = fs.readFileSync(`${HOME}/kpi/facts.jsonl`, 'utf8').trim().split('\n').slice(-3000).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((r) => r?.t === 'fact');
    const at = rows.filter((r) => r.metric?.startsWith('game.')).at(-1)?.at;
    const now_ = rows.filter((r) => r.at === at);
    // players only: the operator's ?s=selftest rounds are left out, so a test round wakes nobody (ask fb1a13e219)
    const nc = (subject) => now_.find((r) => r.metric === 'game.newcomers' && r.subject === subject)?.value;
    // Since 2026-12-31 per 100 (about once a day) and per 25: one line per new player woke the agent every hour and 8 of 10 posts said nothing.
    // A source that brings players for the first time still wakes it at once: one line when a link tag reaches 5 first-time players.
    const step = (n, by) => (typeof n === 'number' ? Math.floor(n / by) * by : undefined);
    mark('newcomers', typeof nc('all') === 'number' ? step(nc('all') - (nc('src:selftest') ?? 0), 100) : undefined);
    for (const r of now_.filter((x) => x.metric === 'game.newcomers' && /^src:/.test(x.subject) && x.subject !== 'src:selftest' && x.value >= 5)) lines.push(`source ${r.subject.slice(4)} brings-players`);
    mark('heard', step(now_.filter((r) => r.metric === 'game.visits' && String(r.subject).startsWith('heard:')).reduce((s, r) => s + (r.value || 0), 0), 25));
  } catch { /* idem */ }
}
try { fs.writeFileSync(HW, JSON.stringify(hw)); } catch {}
for (const [k, v] of Object.entries(hw)) lines.push(`${k} ${v}`);

// 5. wake only on something NEW: if every current line was already in the last output, repeat that output unchanged
const LAST = `${STATE}/signal-last.txt`;
const last = (() => { try { return fs.readFileSync(LAST, 'utf8'); } catch { return ''; } })();
const lastSet = new Set(last.split('\n').filter(Boolean));
const cur = [...new Set(lines)].sort();
let outText = last || 'idle\n';
// While the 2-hourly work run is in progress (dispatched after its last completion, under 30 min ago), hold the old output: a new line
// would start a second, concurrent run of the same agent on the same files (seen 11-23 05:1x and 09:1x). The line wakes it after.
const workBusy = process.env.RUN_BUSY === '1';
if (workBusy) { process.stdout.write(outText); process.exit(0); }
if (cur.some((l) => !lastSet.has(l))) { outText = (cur.length ? cur.join('\n') : 'idle') + '\n'; try { fs.writeFileSync(LAST, outText); } catch {} }
process.stdout.write(outText);
