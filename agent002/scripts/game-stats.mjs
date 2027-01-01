// game-stats: host-side reading of the game's activity log (apps/cookgame/data/events/<day>.jsonl), shared by kpi-collect, predict-run
// and bsky-audit. The log holds no IP, cookie or visitor id: a "visit" is one page session (`sid`, made by the page, gone when it closes),
// and its link tag (`?s=…`) is on its `view` event. Only sessions that came through Cloudflare (they carry a country) are counted, so LAN
// tests and the operator's own play stay out; GAME_STATS_ANY=1 counts everything (tests only). Browsers that send Do Not Track or Global
// Privacy Control are never logged. Known limit: with no visitor id, anybody can inflate these counts by reloading; they measure interest,
// not people. The log is kept 90 days, so totals are "since counting began, last 90 days".
import fs from 'node:fs';
export const GAME_DATA = process.env.GAME_DATA || '/home/ubuntu/source/a9n9/apps/cookgame/data';
// "agent" = every tag agent002 puts on a link (bsky-*, catalogue tags like gameslash, ref-<listing host>), i.e. everything except the
// operator's tags (rd-*, gads-*, selftest) and referrals from search engines and social sites. Same rule as predict and outcomes.mjs.
const OPERATOR_TAG = /^(rd-|gads-|selftest)/, PASSIVE_REF = /^ref-(.*-)?(google|bing|duckduckgo|yahoo|yandex|baidu|ecosia|brave|search|reddit|t-co|facebook|instagram|linkedin|x-com|twitter)/;
const isAgentTag = (t) => !OPERATOR_TAG.test(t) && !PASSIVE_REF.test(t);
// A visit with no ?s= tag but a referring site is counted as src:ref-<host> (dots become dashes, www. dropped, 31 chars at most), so a
// listing that links us untagged (e.g. ilovewebgames.com -> src:ref-ilovewebgames-com) can still be measured. Only the host is kept.
export const refTag = (ref) => { const h = String(ref).toLowerCase().replace(/:\d+$/, '').replace(/^www\./, '').replace(/\./g, '-').replace(/[^a-z0-9-]/g, ''); return /^[a-z0-9]/.test(h) && !/(^|-)beatthechefs-com$/.test(h) ? `ref-${h}`.slice(0, 31).replace(/-+$/, '') : ''; };
// funnel (agent002 dd3beff4c3, e717e77943): where rounds end. A round is one `start`; it ends plated (a score came back) or left. For a
// round that was left, what is known comes from the page's own lines: `first` (first action), `beat` (once a minute while cooking)
// and `away` (the tab was hidden or closed: the second on the clock, what was in the pan, the last actions). furthestStep is the
// furthest thing seen; minute is the last second the round was seen alive. beats = plated rounds that beat the house chef.
const ROUND = new Set(['start', 'first', 'beat', 'away', 'plated', 'nudge', 'cue']);
// The first-step hint (game 077272e, live 2026-11-27T18:17Z): 20 s into a round with no ingredient picked, the sous-chef names the first step once
// and the page logs `nudge`. hint.sinceLive = rounds started after it went live; hint.before = the rounds before it (agent002 05fe1d1848).
const HINT_LIVE = '2026-11-27T18:17:00Z';
// The next-move cue (game 507a4e1, live 2026-11-29T21:19Z, agent002 933155a8ea, 410c3d5dda): Level 1 only, on a device's rounds 1 to 3 (the
// `n` on `start`; 0 = a browser that keeps no counter, also eligible); idle 9 s with food in the pan or on the board, the page names one
// move and logs `cue` {kind}. cue.sinceLive / before = rounds started after / before it went live; eligible = sinceLive rounds whose
// round number allows the cue; shown = rounds where at least one cue appeared; events = cue lines; byKind = cue lines per kind.
const CUE_LIVE = '2026-11-29T21:19:00Z';
const tri = () => ({ started: 0, plated: 0, left: 0 });
// Plating opens at 4:00 of cooking instead of 5:00 (game 1b5f8d6, live 2026-11-30T13:36Z, agent002 7136fd1162). pass.before / sinceLive =
// rounds started before / after; left3to5min = rounds left with 180-299 s seen on the clock; platedBefore5min = plated with under 300 s
// cooked (only possible since the change); medianScore = median judges' total of the plated rounds (null when none).
const PASS240_LIVE = '2026-11-30T13:36:00Z';
const passSide = () => ({ started: 0, plated: 0, left: 0, left3to5min: 0, platedBefore5min: 0, medianScore: null, scores: [] });
const median = (a) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const MINUTES = ['under 1 min', '1-2 min', '2-3 min', '3-4 min', '4-5 min', '5-6 min (plating open)'];
function roundsOf(evs) {
  const done = []; let r = null; const close = () => { if (r) done.push(r); r = null; };
  for (const e of evs) {
    if (e.e === 'start') { close(); r = { level: LV(e.level), n: Number(e.n) || 0, cues: [], at: String(e.t), day: String(e.t).slice(0, 10), sec: 0, acted: false, prep: false, pan: false }; continue; }
    if (!r) continue;
    if (e.e === 'first') { r.acted = true; r.sec = Math.max(r.sec, Number(e.sec) || 0); if (e.type && e.type !== 'heat') r.prep = true; }
    else if (e.e === 'nudge') r.nudged = true;
    else if (e.e === 'cue') r.cues.push(typeof e.kind === 'string' && /^[a-z]{1,10}$/.test(e.kind) ? e.kind : 'other');
    else if (e.e === 'beat') { r.acted ||= (Number(e.acts) || 0) > 0; r.sec = Math.max(r.sec, (Number(e.min) || 0) * 60); if (e.items > 0) r.pan = true; }
    else if (e.e === 'away') { r.sec = Math.max(r.sec, Number(e.sec) || 0); if (e.items > 0) r.pan = true; if (Array.isArray(e.log) && e.log.length) { r.acted = true; if (e.log.some((x) => x?.[1] && x[1] !== 'heat')) r.prep = true; } }
    else if (e.e === 'plated') { if (e.official === false) { r.noScore = true; close(); } else { r.plated = true; r.win = e.win === true; r.total = Number.isFinite(e.total) ? e.total : null; r.psec = Number(e.sec) || 0; r.day = String(e.t).slice(0, 10); close(); } }
  }
  close(); return done;
}
const stepOf = (r) => (r.noScore ? 'plated but the server gave no score' : r.sec >= 300 ? 'last minute (plating open)' : r.pan ? 'cooking (food in the pan)' : r.prep ? 'prep (chopping or adding, nothing in the pan yet)' : r.acted ? 'burner only (set the heat, touched no ingredient)' : 'no action after pressing start');
const LV = (x) => (x === 2 || x === 3 ? x : 1);   // an event with no level field is a Level 1 round (the field came with Level 2)
export function gameStats(dataDir = GAME_DATA, { any = process.env.GAME_STATS_ANY === '1' } = {}) {
  const dir = `${dataDir}/events`; const sessions = new Map(); let files = []; const nextS = new Map();
  // sharePage (agent002 9f59adcacb, logged from 2026-11-27): the server's own lines for a share page (/p/<plate>) being opened and for its
  // 'Cook this same dish' button being followed (a landing on /?dare=…&s=share). They carry no page session, so they are counted as
  // lines: opened = by browsers, openedByBots = link-preview fetchers and crawlers, cookPressed = button followed by a browser.
  const sharePage = { opened: 0, openedByBots: 0, cookPressed: 0 };
  try { files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d\.jsonl$/.test(f)).sort(); } catch { throw new Error('no game activity log (events folder not readable)'); }
  const passRows = [];  // first rounds that open early, 2027-01-01
  const tmrRows = [];   // tomorrow's-dishes test, 2026-12-28
  for (const f of files) for (const l of fs.readFileSync(`${dir}/${f}`, 'utf8').split('\n')) { if (!l) continue; let e; try { e = JSON.parse(l); } catch { continue; }
    if (!e.sid && (any || e.c)) { if (e.e === 'popen') sharePage[e.bot ? 'openedByBots' : 'opened'] += 1; else if (e.e === 'land' && e.src === 'share' && e.dare && !e.bot) sharePage.cookPressed += 1; }
    if (e.sid && ['view', 'plated', 'claim', 'again'].includes(e.e)) { const q = nextS.get(e.sid) ?? { p: [] }; nextS.set(e.sid, q); if (e.c) q.c = 1; if (e.e === 'view') q.tag = e.src || q.tag; if (e.e === 'plated') { q.p.push(Date.parse(e.t)); if (q.p.length === 1) q.arm = e.next; } if (e.e === 'claim' && e.step === 'pin' && e.ok) q.pin = 1; if (e.e === 'again' && e.via === 'next') q.tap = 1; }
    if (e.sid && e.tmr && (e.e === 'plated' || e.e === 'view')) tmrRows.push({ sid: e.sid, c: e.c, e: e.e, tmr: String(e.tmr), days: e.tmrDays, src: e.src });
    if (e.sid && ((e.pass && (e.e === 'start' || e.e === 'plated')) || (e.passArm && e.e === 'view'))) passRows.push({ sid: e.sid, c: e.c, e: e.e, arm: String(e.pass ?? e.passArm), n: e.n, days: e.passDays, total: e.total, sec: e.sec });
    if (!e.sid || typeof e.e !== 'string') continue; let s = sessions.get(e.sid); if (!s) sessions.set(e.sid, s = { src: '', c: null, view: 0, fresh: 0, start: 0, plated: 0, share: 0, claim: 0, heard: '' });
    if (ROUND.has(e.e)) (s.ev ??= []).push(e);
    if (e.e === 'rail') (s.rail ??= []).push([String(e.t).slice(0, 10), e.did, typeof e.game === 'string' && /^[a-z0-9-]{1,24}$/.test(e.game) ? e.game : 'other']);
    if (e.c) s.c = e.c; if (e.dev && !s.dev) s.dev = e.dev; if (e.e === 'view') { s.view = 1; if (s.tag == null) { s.tag = typeof e.src === 'string' && /^[a-z0-9-]{1,24}$/.test(e.src) ? e.src : ''; s.host = typeof e.ref === 'string' ? e.ref.toLowerCase().replace(/[^a-z0-9.-]/g, '').slice(0, 60) : ''; s.touch = e.touch === true; } if (e.visits === 1) s.fresh = 1; if (Number.isFinite(e.visits)) s.vn = e.visits; if (s.vt == null) { s.vt = Date.parse(e.t) || 0; s.vk = `${e.w}x${e.h}`; } if (typeof e.src === 'string' && /^[a-z0-9-]{1,24}$/.test(e.src)) s.src = e.src; else if (!s.src && typeof e.ref === 'string' && e.ref) { const h = refTag(e.ref); if (h) s.src = h; } }
    else if (e.e === 'start') { s.start = 1; const n = LV(e.level); ((s.lv ??= {})[n] ??= { started: 0, plated: 0 }).started += 1; } else if (e.e === 'plated' && e.official !== false) { s.plated += 1; const n = LV(e.level); ((s.lv ??= {})[n] ??= { started: 0, plated: 0 }).plated += 1; } else if (e.e === 'share') { s.share += 1; const v = typeof e.via === 'string' && /^[a-z]{1,12}$/.test(e.via) ? e.via : 'other'; (s.via ??= {})[v] = (s.via[v] ?? 0) + 1; } else if (e.e === 'claim' && e.step === 'pin' && e.ok) s.claim = 1;
    else if (e.e === 'heard' && typeof e.a === 'string' && /^[a-z]{1,8}$/.test(e.a)) s.heard = e.a;
    if (e.e === 'claim' && typeof e.step === 'string') { const c = (s.cl ??= { t: String(e.t) }); if (/^[A-E]$/.test(e.arm)) c.arm = e.arm; if (e.step === 'offered' || e.step === 'seen' || e.step === 'name' || e.step === 'skipname' || e.step === 'remind' || e.step === 'remindskip') c[e.step] = 1; else if (e.step === 'code' && e.ok) c.code = 1; else if (e.step === 'pin' && e.ok) c.pin = 1; } }
  // heard:<answer> = sessions that answered the optional end-screen "Where did you hear about this game?" (site|search|ai|friend|other|skip)
  // newcomers = visits from a browser on its first ever visit (the page's own local counter = 1): the nearest thing to 'people' without an id
  const zero = () => ({ visits: 0, newcomers: 0, started: 0, plated: 0, shared: 0, claimed: 0 }); const by = { all: zero(), agent: zero() };
  const put = (k, s) => { const b = (by[k] ??= zero()); b.visits += s.view; b.newcomers += s.fresh; b.started += s.start; b.plated += s.plated; b.shared += Math.min(s.share, s.plated); b.claimed += s.claim; };
  // Twin views: some listing pages (gameslash, from 11-20) load the game twice in one second, once tagged and once bare, from one browser (same window size;
  // the visit counter may differ by one). Drop the bare twin so a single person is not counted twice (asked by agent002, c682ae3bbb).
  const today = new Date().toISOString().slice(0, 10), funnel = { openingScreen: { visits: 0, started: 0, neverStarted: 0, byDevice: {}, bySource: {} }, byLevel: {} };
  // openingScreen.byDevice / bySource (agent002 08b6d63888): the same visits split by phone or computer (the server's read of the browser name;
  // touchScreen = the page's own report of a touch pointer) and by the ?s= tag ('no tag' = none). untaggedReferrers (agent002 94e43d3d05):
  // visits with no ?s= tag in the last 7 days by the site the browser said it came from, top 10. depthBySource (agent002 86bfbf4b6e):
  // per tag, sessions that plated and how far they went. Counts only.
  const os3 = () => ({ visits: 0, started: 0, neverStarted: 0 }), weekAgo = Date.now() - 7 * 864e5, refs = {}, depth = {};
  const os = (o, k, s) => { const b = (o[k] ??= os3()); b.visits += 1; b[s.start ? 'started' : 'neverStarted'] += 1; };
  const tagged = [...sessions.values()].filter((s) => s.src && s.vt != null);
  const twin = (s) => !s.src && s.vt != null && tagged.some((o) => o.vk === s.vk && Math.abs(o.vt - s.vt) <= 2000);
  for (const s of sessions.values()) { if (!any && !s.c) continue; if (twin(s)) continue; put('all', s); if (s.src) { put(`src:${s.src}`, s); if (isAgentTag(s.src)) put('agent', s); } if (s.heard) put(`heard:${s.heard}`, s);
    // via:<button> = share presses per button (card, x, bsky, facebook, whatsapp, copy, native), players only: ?s=selftest test rounds left out (agent002 352ea097ca)
    // level:<n> = rounds started and rounds plated (scored) on that level, counted per round, email or not; ?s=selftest left out (agent002 6f2d3a3a6c)
    if (s.src !== 'selftest') { if (s.view) { funnel.openingScreen.visits += 1; funnel.openingScreen[s.start ? 'started' : 'neverStarted'] += 1;
        os(funnel.openingScreen.byDevice, s.dev === 'm' ? 'phone or tablet' : s.dev === 'd' ? 'computer' : 'not known', s); if (s.touch) os(funnel.openingScreen.byDevice, 'touchScreen (any device)', s); os(funnel.openingScreen.bySource, s.tag || 'no tag', s);
        if (!s.tag && s.vt >= weekAgo) { const r = (refs[s.host || 'no referrer sent (typed, bookmark, app, or a site that hides it)'] ??= { visits: 0, started: 0, plated: 0 }); r.visits += 1; r.started += s.start; r.plated += s.plated; } }
      if (s.plated) { const d = (depth[s.tag || 'no tag'] ??= { sessionsThatPlated: 0, plates: 0, platedMoreThanOnce: 0, reachedLevel2: 0, reachedLevel3: 0 }); d.sessionsThatPlated += 1; d.plates += s.plated; if (s.plated > 1) d.platedMoreThanOnce += 1; if (s.lv?.[2]?.plated) d.reachedLevel2 += 1; if (s.lv?.[3]?.plated) d.reachedLevel3 += 1; }
      for (const r of roundsOf(s.ev ?? [])) { const L = (funnel.byLevel[r.level] ??= { started: 0, plated: 0, beats: 0, left: 0, platedToday: 0, beatsToday: 0, leftByStep: {}, leftByMinute: Object.fromEntries(MINUTES.map((m) => [m, 0])), hint: { liveSince: HINT_LIVE, before: { started: 0, plated: 0, left: 0 }, sinceLive: { started: 0, plated: 0, left: 0 }, shown: 0, shownThenPlated: 0, shownThenLeft: 0 },
          pass: { liveSince: PASS240_LIVE, opensAtSecond: { before: 300, sinceLive: 240 }, before: passSide(), sinceLive: passSide() },
          cue: { liveSince: CUE_LIVE, before: tri(), sinceLive: tri(), eligibleSinceLive: tri(), notEligibleSinceLive: tri(), shown: 0, shownThenPlated: 0, shownThenLeft: 0, eligibleNeverShown: tri(), events: 0, byKind: {} } });
        { const H = L.hint, side = r.at >= HINT_LIVE ? H.sinceLive : H.before; side.started += 1; side[r.plated ? 'plated' : 'left'] += 1; if (r.nudged) { H.shown += 1; H[r.plated ? 'shownThenPlated' : 'shownThenLeft'] += 1; } }
        { const C = L.cue, end = r.plated ? 'plated' : 'left', add = (t) => { t.started += 1; t[end] += 1; }, live = r.at >= CUE_LIVE; add(live ? C.sinceLive : C.before);
          if (live) { const el = r.level === 1 && r.n <= 3; add(el ? C.eligibleSinceLive : C.notEligibleSinceLive); if (el && !r.cues.length) add(C.eligibleNeverShown); }
          if (r.cues.length) { C.shown += 1; C[r.plated ? 'shownThenPlated' : 'shownThenLeft'] += 1; C.events += r.cues.length; for (const k of r.cues) C.byKind[k] = (C.byKind[k] ?? 0) + 1; } }
        { const P = r.at >= PASS240_LIVE ? L.pass.sinceLive : L.pass.before; P.started += 1; if (r.plated) { P.plated += 1; if (r.psec && r.psec < 300) P.platedBefore5min += 1; if (r.total != null) P.scores.push(r.total); } else { P.left += 1; if (r.sec >= 180 && r.sec < 300) P.left3to5min += 1; } }
        L.started += 1; if (r.plated) { L.plated += 1; if (r.win) L.beats += 1; if (r.day === today) { L.platedToday += 1; if (r.win) L.beatsToday += 1; } }
        else { L.left += 1; const st = stepOf(r); L.leftByStep[st] = (L.leftByStep[st] ?? 0) + 1; L.leftByMinute[MINUTES[Math.min(5, Math.floor(r.sec / 60))]] += 1; } } }
    if (s.lv && s.src !== 'selftest') for (const [n, v] of Object.entries(s.lv)) { const b = (by[`level:${n}`] ??= zero()); b.started += v.started; b.plated += v.plated; }
    if (s.via && s.src !== 'selftest') for (const [v, n] of Object.entries(s.via)) { const b = (by[`via:${v}`] ??= zero()); b.shared += n; } }
  // plateRecords = every scored plate the server stored, per level, with its own verdict against the house chef. It includes plates from browsers
  // that asked not to be tracked (no page events, so they are missing from `beats` above) and test rounds.
  const plateRecords = {}; try { for (const pf of fs.readdirSync(`${dataDir}/plates`)) { try { const p = JSON.parse(fs.readFileSync(`${dataDir}/plates/${pf}`, 'utf8')); if (!p.duel) continue; const R = (plateRecords[LV(p.level)] ??= { scored: 0, beats: 0, beatsFromUntrackedBrowsers: 0, bestPlayerTotal: 0 }); R.scored += 1; R.bestPlayerTotal = Math.max(R.bestPlayerTotal, Number(p.total) || 0); if (p.duel.win) { R.beats += 1; if (!p.sid) R.beatsFromUntrackedBrowsers += 1; } } catch {} } } catch {}
  for (const L of Object.values(funnel.byLevel)) for (const P of [L.pass.before, L.pass.sinceLive]) { P.medianScore = median(P.scores); delete P.scores; }
  funnel.untaggedReferrers = { days: 7, top: Object.fromEntries(Object.entries(refs).sort((a, b) => b[1].visits - a[1].visits).slice(0, 10)) }; funnel.depthBySource = depth;
  // rail (agent002 d1d10e4903, logged from 2026-12-03 20:5xZ, game 368c522): the row of other daily games under the share box on the score
  // screen. shown = score screens where the row appeared with at least one card; clicks = cards pressed. Players only: ?s=selftest left out.
  // It never appears in embed mode or for a browser that sends Do Not Track, and those browsers log no play events at all.
  const rail = { shown: 0, clicks: 0, clicksByGame: {}, byDay: {} };
  for (const s of sessions.values()) { if (!s.rail || s.tag === 'selftest' || s.src === 'selftest') continue;
    for (const [day, did, game] of s.rail) { const d = (rail.byDay[day] ??= { shown: 0, clicks: 0 }); if (did === 'shown') { rail.shown += 1; d.shown += 1; } else if (did === 'click') { rail.clicks += 1; d.clicks += 1; rail.clicksByGame[game] = (rail.clicksByGame[game] || 0) + 1; } } }
  // funnel.claim (agent002 6405e67924): the score-screen claim as steps, per visit, players only, split at the moment the board name
  // moved in front of the email (game af4e04b, live 2026-12-09 01:22Z). A visit is placed by the time its claim box was first offered.
  { const CUT = '2026-12-09T01:22:00Z', z = () => ({ offered: 0, seen: 0, named: 0, skippedName: 0, emailTyped: 0, confirmed: 0 }), claim = { nameFirstSince: CUT, before: z(), after: z(),
      meaning: 'visits, not rounds. offered = a signed-out player finished a round and the claim box was put on the score screen; seen = at least half of it was on screen; named = typed a board name and pressed Next (exists only after the change); skippedName = took the link "No board, just email me the recipe"; emailTyped = an email was accepted and a code sent; confirmed = the code was right (this is the "claimed" in game stats). Before the change the box asked for the email first, so named and skippedName are 0 there.' };
    for (const s of sessions.values()) { if (!s.cl || s.tag === 'selftest') continue; const b = claim[s.cl.t >= CUT ? 'after' : 'before'];
      b.offered += s.cl.offered ? 1 : 0; b.seen += s.cl.seen ? 1 : 0; b.named += s.cl.name ? 1 : 0; b.skippedName += s.cl.skipname ? 1 : 0; b.emailTyped += s.cl.code ? 1 : 0; b.confirmed += s.cl.pin ? 1 : 0;
      if (s.cl.arm && s.cl.t >= '2026-12-26T10:43:00Z') { const r = (claim.armsE ??= { since: '2026-12-26T10:43:00Z', meaning: 'A = board name, then email before anything shows. E = the name goes on today\'s board at once with no email; an email then keeps it. named = in A typed a name and pressed Next, in E the name was posted. Compare named / offered and confirmed / offered; 40 offers per side.', A: z(), E: z() })[s.cl.arm]; if (r) { r.offered += s.cl.offered ? 1 : 0; r.seen += s.cl.seen ? 1 : 0; r.named += s.cl.name ? 1 : 0; r.skippedName += s.cl.skipname ? 1 : 0; r.emailTyped += s.cl.code ? 1 : 0; r.confirmed += s.cl.pin ? 1 : 0; } }
      if (s.cl.arm && s.cl.t >= '2026-12-24T23:42:00Z') { const r = (claim.armsD ??= { since: '2026-12-24T23:42:00Z', meaning: 'A = board name, then email. D = one reminder mail when the next dishes are ready (tap, then email). Every device drew again at this time. tapped = pressed "Yes, email me once"; toBoard = chose the leaderboard instead. Compare confirmed / offered. C was stopped here (0 emails from 44 offers).', A: { ...z(), tapped: 0, toBoard: 0 }, D: { ...z(), tapped: 0, toBoard: 0 } })[s.cl.arm]; if (r) { r.offered += s.cl.offered ? 1 : 0; r.seen += s.cl.seen ? 1 : 0; r.tapped += s.cl.remind ? 1 : 0; r.toBoard += s.cl.remindskip ? 1 : 0; r.named += s.cl.name ? 1 : 0; r.skippedName += s.cl.skipname ? 1 : 0; r.emailTyped += s.cl.code ? 1 : 0; r.confirmed += s.cl.pin ? 1 : 0; } }
      if (s.cl.arm && s.cl.arm !== 'D' && s.cl.arm !== 'E') { const a = ((claim.arms ??= { meaning: 'A/B since 2026-12-21 (b985ccd778). A = board name, then email (two steps). B = name (optional) and email on one screen. Same columns; in B, named/skippedName are counted when the email is sent. Compare confirmed / offered.', A: z(), B: z(), C: z(), note: 'B stopped 2026-12-23 (0 emails from 48 offers). C since 2026-12-23: as A, with a suggested board name already in the box. From 12-23 compare A and C on offers after the switch: funnel.claim.armsSince.' })[s.cl.arm]);
        if (s.cl.t >= '2026-12-23T05:00:00Z') { const q = ((claim.armsSince ??= { since: '2026-12-23T05:00:00Z', A: z(), C: z() })[s.cl.arm]); if (q) { q.offered += s.cl.offered ? 1 : 0; q.seen += s.cl.seen ? 1 : 0; q.named += s.cl.name ? 1 : 0; q.skippedName += s.cl.skipname ? 1 : 0; q.emailTyped += s.cl.code ? 1 : 0; q.confirmed += s.cl.pin ? 1 : 0; } } a.offered += s.cl.offered ? 1 : 0; a.seen += s.cl.seen ? 1 : 0; a.named += s.cl.name ? 1 : 0; a.skippedName += s.cl.skipname ? 1 : 0; a.emailTyped += s.cl.code ? 1 : 0; a.confirmed += s.cl.pin ? 1 : 0; } }
    funnel.claim = claim; }
  // second-round button (agent002 f303615061): visits whose first plate carries an arm. second15 = another plate within 15 minutes of the first.
  { const z = () => ({ visitsThatPlated: 0, tapped: 0, second15: 0, confirmed: 0 }), o = { since: '2026-12-25', meaning: 'Y = the score screen has a button that starts the next dish in one tap; N = only Rematch at the bottom. Visits, not people; compare second15 / visitsThatPlated between Y and N. Before the test: 27% to 29% cooked a second round within 15 minutes.', Y: z(), N: z() };
    for (const q of nextS.values()) { const a = o[q.arm === 'Y' || q.arm === 'N' ? q.arm : '']; if (!a || q.tag === 'selftest' || (!any && !q.c)) continue; a.visitsThatPlated += 1; if (q.tap) a.tapped += 1; if (q.pin) a.confirmed += 1; if (q.p[1] && q.p[1] - q.p[0] <= 900_000) a.second15 += 1; }
    funnel.secondRound = o; }
  // tomorrow's dishes by name on the score screen (agent002 4ea4170b38). A device draws its half at its first scored round; a later visit reports the half once a day.
  { const z = () => ({ devices: 0, backNextDay: 0, backDays2to7: 0 }), o = { since: '2026-12-28', meaning: 'Y = right under the score, the streak and tomorrow\'s dishes by name; N = the streak and a countdown at the bottom of the score screen, as before. devices = first scored round in the test. backNextDay = visits by those devices one day (UTC) after the draw, at most one per device; backDays2to7 = device-days on days 2 to 7. Compare backNextDay / devices, and backDays2to7 / devices once the devices are 7 days old.', Y: z(), N: z() };
    const test = new Set([...sessions].filter(([, x]) => x.tag === 'selftest').map(([k]) => k));
    for (const r of tmrRows) { const a = o[r.tmr[0]]; if (!a || test.has(r.sid) || r.src === 'selftest' || (!any && !r.c)) continue; if (r.e === 'plated') { if (r.tmr.endsWith('new')) a.devices += 1; } else if (r.days === 1) a.backNextDay += 1; else if (r.days >= 2 && r.days <= 7) a.backDays2to7 += 1; }
    funnel.tomorrow = o; }
  // plating from 2:30 in the first three Level 1 rounds, half of the new devices (agent002 0ec8ded698). The half is drawn at a device's first
  // round ever, kept on the device and reported once a day on later visits, like the test above.
  { const z = () => ({ devices: 0, firstRoundFinished: 0, roundsStarted: 0, roundsFinished: 0, backNextDay: 0, backDays2to7: 0, scores: [], secs: [] }), o = { since: '2027-01-01', meaning: 'Y = the plate button opens at 2:30, N = at 4:00 as before; only new devices, only their first three Level 1 rounds. devices = first rounds ever started in the test; firstRoundFinished = visits with that first round that finished a round; back... = visits by those devices on a later day. Compare firstRoundFinished / devices first, then backNextDay / devices.', Y: z(), N: z() };
    const test = new Set([...sessions].filter(([, x]) => x.tag === 'selftest').map(([k]) => k)), firstSid = new Set(), done = new Set();
    const rows = passRows.filter((r) => o[r.arm] && r.arm.length === 1 && !test.has(r.sid) && (any || r.c));
    for (const r of rows) { const a = o[r.arm]; if (r.e === 'start') { a.roundsStarted += 1; if (r.n === 1) { a.devices += 1; firstSid.add(r.sid); } } else if (r.e === 'plated') { a.roundsFinished += 1; if (Number.isFinite(r.total)) a.scores.push(r.total); if (Number.isFinite(r.sec)) a.secs.push(r.sec); if (firstSid.has(r.sid) && !done.has(r.sid)) { done.add(r.sid); a.firstRoundFinished += 1; } } else if (r.days === 1) a.backNextDay += 1; else if (r.days >= 2 && r.days <= 7) a.backDays2to7 += 1; }
    for (const k of ['Y', 'N']) { o[k].medianScore = median(o[k].scores); o[k].medianSecondsToPlate = median(o[k].secs); delete o[k].scores; delete o[k].secs; }
    funnel.earlyPlate = o; }
  // agent002's top goal since 2026-12-28 (Arun): people who come back. A return visit = a visit by a browser on its 2nd or later visit
  // (the game's own counter on the device; a browser that keeps no counter is in neither). Rolling 7 days, selftest and twins left out.
  const returns = (() => { const now = Date.now(), W = 7 * 864e5, z = () => ({ visits: 0, newcomers: 0, newcomersStarted: 0, newcomersWithARound: 0, returnVisits: 0, fifthOrLater: 0, returnVisitsWithARound: 0 }), o = { last7d: z(), previous7d: z() };   // newcomersStarted / WithARound (2027-01-01): first-ever visits that started a round / finished one
    const bySource = {}, byVisitNumber = {};   // last 7 days; the source is the link tag of THIS visit ('' = no tag: typed, bookmarked or an untagged link), not where the player first came from
    for (const x of sessions.values()) { if (!x.vt || x.tag === 'selftest' || (!any && !x.c) || twin(x)) continue; const age = now - x.vt, b = age < W ? o.last7d : age < 2 * W ? o.previous7d : null; if (!b) continue;
      b.visits += 1; if (x.vn === 1) { b.newcomers += 1; if (x.start) b.newcomersStarted += 1; if (x.plated) b.newcomersWithARound += 1; } if (x.vn > 1) { b.returnVisits += 1; if (x.plated) b.returnVisitsWithARound += 1; } if (x.vn >= 5) b.fifthOrLater += 1;
      if (b === o.last7d) { const q = bySource[x.tag || 'untagged'] ??= z(); q.visits += 1; if (x.vn === 1) { q.newcomers += 1; if (x.start) q.newcomersStarted += 1; if (x.plated) q.newcomersWithARound += 1; } if (x.vn > 1) { q.returnVisits += 1; if (x.plated) q.returnVisitsWithARound += 1; } if (x.vn >= 5) q.fifthOrLater += 1;
        if (x.vn >= 1) { const k = x.vn >= 10 ? '10+' : String(x.vn); byVisitNumber[k] = (byVisitNumber[k] ?? 0) + 1; } } }
    return { ...o, bySource: Object.fromEntries(Object.entries(bySource).sort((p, q) => q[1].returnVisits - p[1].returnVisits)), byVisitNumber }; })();
  return { returns, files: files.length, firstDay: files[0]?.slice(0, 10) ?? null, lastDay: files.at(-1)?.slice(0, 10) ?? null, countedOnlyPublic: !any, by, sharePage, rail, funnel, plateRecords };
}
if (import.meta.url === `file://${process.argv[1]}`) console.log(JSON.stringify(gameStats(), null, 1));
