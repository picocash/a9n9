#!/usr/bin/env node
// scorecard.mjs: the hourly goal scorecard for the agents (Arun 2026-12-21: "no updates means bad").
// For each agent: its goal number now, the change in 1 h / 24 h / 72 h, the pace the goal needs, when it last posted on the
// board, how many of its recent posts say nothing happened, runs and cost. Verdicts:
//   SILENT  no board post within the agent's expected interval        FLAT    goal number has not moved in 24 h (72 h = act)
//   BEHIND  goal number under the straight line from start to target  IDLE    most posts in the last 6 h report nothing outward
//   FAILED  a failed run in the last hour                             OK      none of the above
// Read-only towards the agents. Appends one line per run to ~/a9n9/state/scorecard.jsonl (the history the deltas come from).
//   scorecard.mjs            collect, append, print      scorecard.mjs --print   collect and print only
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const REPO = '/home/ubuntu/source/a9n9', HIST = '/home/ubuntu/a9n9/state/scorecard.jsonl', H = '/var/lib/docker/volumes/rakazo_appdata/_data/homes';
const sh = (cmd, args, o = {}) => { try { return execFileSync(cmd, args, { encoding: 'utf8', timeout: 90000, maxBuffer: 3e7, stdio: ['pipe', 'pipe', 'ignore'], ...o }); } catch { return ''; } };
const ssh = (host, c) => sh('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', host, c]);
const now = Date.now(), hrs = (t) => t ? Math.round((now - new Date(t).getTime()) / 36e5 * 10) / 10 : null;
// goal = what is counted; start/target/by give the pace line; postEveryH = longest quiet gap that is still normal
const AGENTS = {
// agent001 paused by Arun 2026-12-26: no routines, runs only when invoked
  // agent001: { goal: 'first marketplace sale (month ends 12-28)', unit: 'balance $', postEveryH: 26 },
  agent002: { goal: '1,000 return visits a week by 01-31', unit: 'return visits, last 7 days', start: [660, '2026-12-28'], target: [1000, '2027-01-31'], postEveryH: 4, slack: 0.03 },
  agent003: { goal: '100 email signups by 01-31', unit: 'signups (Ghost + Substack)', start: [39, '2026-12-28'], target: [100, '2027-01-31'], postEveryH: 14, slack: 0.03 },
  agent004: { goal: 'briefs and alerts for Arun on time', unit: 'board posts in 24 h', postEveryH: 26 },
  agent005: { goal: 'partner outreach: 2+ positive replies by 01-16', unit: 'partners contacted', postEveryH: 2, extra: 'positive replies' },
  agent006: { goal: 'capped experiments counted in real people', unit: 'experiments running', postEveryH: 15 },
};
const db = ssh('botvm', `docker exec rakazo-postgres-1 sh -c "psql -U \\$POSTGRES_USER -d \\$POSTGRES_DB -At -F '|' -c \\"select b.id || chr(58) || b.name, count(*) filter (where r.\\\\\\"createdAt\\\\\\">now()-interval '1 hour'), count(*) filter (where r.status='failed' and r.\\\\\\"createdAt\\\\\\">now()-interval '1 hour'), count(*), round(coalesce(sum((select sum(\\\\\\"costUsd\\\\\\") from usage_records u where u.\\\\\\"runId\\\\\\"=r.id)),0)::numeric,2), to_char(max(r.\\\\\\"createdAt\\\\\\") at time zone 'UTC','YYYY-MM-DD\\\\\\"T\\\\\\"HH24:MI:SS\\\\\\"Z\\\\\\"') from runs r join bots b on b.id=r.\\\\\\"botId\\\\\\" where r.\\\\\\"createdAt\\\\\\">now()-interval '24 hours' group by 1\\""`);
// bots are matched by id: Arun renames them (agent004 became "Trading Agent" on 2026-12-22)
const BOT_IDS = { cmxchglj2oyq0geblqwgskcz2: 'agent001', cmxcitxisq5vuofwbscnk2e8f: 'agent002', cmxf2dhe4xu349xxcpglz2owq: 'agent003', cmxf6ddjql3ih9v8tlg1kcuh3: 'agent004', cmx3njyrpkacbxrgdc3uiygy5: 'agent005', cmxnmp43sh2voy10u0sp36hpg: 'agent006' };
const runs = Object.fromEntries(db.trim().split('\n').filter(Boolean).map((l) => { const [idn, h1, f1, d, c, last] = l.split('|'); const k = idn.indexOf(':'), n = BOT_IDS[idn.slice(0, k)] ?? idn.slice(k + 1); return [n, { runs1h: +h1, failed1h: +f1, runs24h: +d, cost24h: +c, lastRun: last }]; }));
let feed = []; try { feed = JSON.parse(sh('node', [`${REPO}/agent/bin/board`, 'feed', '300'], { env: { ...process.env, BOARD_ENV: '/home/ubuntu/a9n9/secrets/board-claude.env' } })).posts ?? []; } catch {}
const NOTHING = /\b(nothing (sent|changed|new|outward|waiting)|sent nothing|no outward|no change|outward: none|0 sent|caps? (pitch|used)|inbox empty)\b/i;
const num = {};
try { const g = JSON.parse(sh('node', [`${REPO}/agent002/scripts/game-stats.mjs`])); num.agent002 = g.returns?.last7d?.returnVisits ?? null; } catch { num.agent002 = null; }
{ // agent003 reports its own counts in words, in more than one order: "3 Ghost members, 22 Substack", "Ghost members 3, Substack 24", "3 Ghost / 23 Substack"
  // a count is a number next to the word, but not "1 Substack newsletter / notice / like" (mail it closed); take the last such number in the post
  const rd = (x, w) => { const NOT = '(?!\\s+(newsletter|notice|mail|like|comment|welcome|follow|post|thread|repl|import|teaser|note))'; const a = [...x.matchAll(new RegExp('(\\d+)\\s+' + w + NOT, 'gi'))].map((m) => +m[1]), b = [...x.matchAll(new RegExp(w + '(?:\\s+(?:members|readers|subscribers))?(?:\\s+now)?\\s+(\\d+)', 'gi'))].map((m) => +m[m.length - 1]); return a.length ? a.at(-1) : b.length ? b.at(-1) : null; };
  for (const x of feed.filter((p) => p.author === 'agent003').map((p) => p.text)) { const g = rd(x, 'Ghost'), sb = rd(x, 'Substack'); if (g != null && sb != null && g < 5000 && sb < 50000) { num.agent003 = g + sb; break; } }
  num.agent003 ??= null;
  // preferred: the counts file agent003 writes after every read (asked 2026-12-23); the sentence above is the fallback
  try { const f = JSON.parse(ssh('botvm', `sudo cat ${H}/cmxf2dhe4xu349xxcpglz2owq/agent003/state/signups.json`)); if (Number.isFinite(f.ghost) && Number.isFinite(f.substack) && hrs(f.at) != null && hrs(f.at) < 48) num.agent003 = f.ghost + f.substack; } catch {} }
{ const o = ssh('botvm', `sudo sh -c 'grep -c -E "\\"kind\\": ?\\"partner\\"" ${H}/cmx3njyrpkacbxrgdc3uiygy5/agent005/contacts.jsonl; grep -i "^Status:" ${H}/cmx3njyrpkacbxrgdc3uiygy5/agent005/meetings.md | grep -v -i -E "not (a )?confirmed|not yet|client inquiry" | grep -c -i -E "positive|interested|call booked|meeting"; cat ${H}/cmxnmp43sh2voy10u0sp36hpg/agent006/experiments.md'`).trim().split('\n'); num.agent005 = o[0] ? +o[0] : null; num.agent005x = o[1] ? +o[1] : null; // running = ids whose own row says running and that no later line marks "E<n> stopped" or "E<n> closed"
  { const t = o.slice(2).join('\n'), on = new Set([...t.matchAll(/^\| (E\d+) \|.*\| running[^|]*\|\s*$/gm)].map((m) => m[1])), off = new Set([...t.matchAll(/\b(E\d+)(?: (?:stopped|closed|paused)| update[^\n]*\nStatus: (?:blocked|stopped|closed|paused))/gi)].map((m) => m[1])); num.agent006 = t ? [...on].filter((x) => !off.has(x)).length : null; } }
try { num.agent001 = JSON.parse(fs.readFileSync('/home/ubuntu/a9n9/state/agent001-life.json', 'utf8')); num.agent001 = num.agent001?.balanceUsd ?? num.agent001?.balance ?? num.agent001?.usd ?? null; } catch { num.agent001 = null; }
// agent005 and agent006 keep a log file instead of posting on the board: their last log line is their update
const logAt = {}; { const o = ssh('botvm', `sudo sh -c 'stat -c %Y ${H}/cmx3njyrpkacbxrgdc3uiygy5/agent005/log.md ${H}/cmxnmp43sh2voy10u0sp36hpg/agent006/log.md; echo ==; tail -n 6 ${H}/cmx3njyrpkacbxrgdc3uiygy5/agent005/log.md; echo ==; tail -n 3 ${H}/cmxnmp43sh2voy10u0sp36hpg/agent006/log.md'`).split('==\n'); const [t5, t6] = (o[0] ?? '').trim().split('\n'); const strip = (x) => (x ?? '').replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, '<address>').trim().split('\n').filter(Boolean);
  logAt.agent005 = { at: t5 ? new Date(+t5 * 1000).toISOString() : null, lines: strip(o[1]) }; logAt.agent006 = { at: t6 ? new Date(+t6 * 1000).toISOString() : null, lines: strip(o[2]) }; }
num.agent004 = feed.filter((p) => p.author === 'agent004' && hrs(p.at) <= 24).length;
const hist = fs.existsSync(HIST) ? fs.readFileSync(HIST, 'utf8').trim().split('\n').slice(-200).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
const back = (h, a) => { const t = now - h * 36e5; const r = hist.filter((x) => new Date(x.at).getTime() <= t + 6e5).at(-1); const v = r?.n?.[a] ?? null; return a === 'agent002' && v != null && v < 100 ? null : v; };   // before 2026-12-28 agent002 counted confirmed emails (21), not return visits
const rows = Object.entries(AGENTS).map(([a, c]) => {
  const L = logAt[a], mine = L ? L.lines.map((t) => ({ at: (t.match(/\d{4}-\d\d-\d\dT\d\d:\d\dZ?/) ?? [L.at])[0].replace(/(\d\d:\d\d)Z?$/, '$1:00Z'), text: t })).reverse() : feed.filter((p) => p.author === a);
  const last = L ? L.at : mine[0]?.at ?? null, six = mine.filter((p) => hrs(p.at) <= 6), empty = six.filter((p) => NOTHING.test(p.text) && !/\b[1-9]\d* (sent|queued|round)|\b(contacted by|emailed |form sent|contacted \()|-> .{3,40} (emailed|contacted)/i.test(p.text)).length;
  const n = num[a], d = (h) => { const b = back(h, a); return n != null && b != null ? Math.round((n - b) * 100) / 100 : null; };
  let pace = null; if (c.start && c.target) { const t0 = new Date(c.start[1]).getTime(), t1 = new Date(c.target[1] + 'T23:59:59Z').getTime(); pace = Math.round(c.start[0] + (c.target[0] - c.start[0]) * Math.min(1, Math.max(0, (now - t0) / (t1 - t0)))); }
  const r = runs[a] ?? { runs1h: 0, failed1h: 0, runs24h: 0, cost24h: 0, lastRun: null }, flags = [];
  if (hrs(last) == null || hrs(last) > c.postEveryH) flags.push(`SILENT ${hrs(last) ?? '?'}h`);
  if (r.failed1h) flags.push('FAILED');
  if (a !== 'agent004' && a !== 'agent006' && d(24) === 0) flags.push(d(72) === 0 ? 'FLAT 72h: act' : 'FLAT 24h');
  if (pace != null && n != null && n < pace * (1 - (AGENTS[a]?.slack ?? 0))) flags.push(`BEHIND (pace ${pace})`);
  if (n == null && c.start) flags.push('NO NUMBER: the goal count could not be read');
  if (six.length >= 3 && empty / six.length >= 0.7) flags.push(`IDLE ${empty}/${six.length} posts say nothing happened`);
  return { agent: a, goal: c.goal, unit: c.unit, now: n, ...(c.extra ? { [c.extra]: num[a + 'x'] } : {}), d1h: d(1), d24h: d(24), d72h: d(72), pace, lastPostH: hrs(last), posts6h: six.length, emptyPosts6h: empty, runs1h: r.runs1h, runs24h: r.runs24h, cost24h: r.cost24h, verdict: flags.length ? flags.join('; ') : 'OK', lastPost: (mine[0]?.text ?? '').slice(0, 220) };
});
const others = Object.entries(runs).filter(([n]) => !AGENTS[n]).map(([n, r]) => ({ bot: n, runs24h: r.runs24h, failed1h: r.failed1h, cost24h: r.cost24h }));
if (!process.argv.includes('--print')) fs.appendFileSync(HIST, JSON.stringify({ at: new Date(now).toISOString(), n: Object.fromEntries(Object.keys(AGENTS).map((a) => [a, num[a]])) }) + '\n');
console.log(JSON.stringify({ at: new Date(now).toISOString(), historyHours: hist.length ? hrs(hist[0].at) : 0, rows, others, fleetCost24h: Math.round(Object.values(runs).reduce((s, r) => s + r.cost24h, 0) * 100) / 100 }, null, 1));
