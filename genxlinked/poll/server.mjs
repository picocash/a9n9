#!/usr/bin/env node
// GenXLinked quick polls: tiny vote counter. No accounts, no cookies, no IPs stored.
// GET  /gxl-api/poll/<id>          -> {id, counts:[...], total}
// POST /gxl-api/poll/<id> {"i":N}  -> counts after the vote. One vote per (salted daily hash of client IP + poll) ; the hash is
// kept only to stop repeat votes and the salt rotates every UTC day, so a hash cannot be tied back to an address later.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
// --- /gxl-api/join: create a free member (unsubscribed until they prove the address with the emailed code) ---
const GHOST = process.env.GHOST_INTERNAL_URL || 'http://ghost:2368', [GK_ID, GK_SECRET] = (process.env.GHOST_ADMIN_KEY || ':').split(':');
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const adminJwt = () => { const n = Math.floor(Date.now() / 1000), h = b64u({ alg: 'HS256', typ: 'JWT', kid: GK_ID }), b = b64u({ iat: n, exp: n + 300, aud: '/admin/' }); return `${h}.${b}.${crypto.createHmac('sha256', Buffer.from(GK_SECRET, 'hex')).update(`${h}.${b}`).digest('base64url')}`; };
const admin = (m, p, body) => fetch(`${GHOST}/ghost/api/admin${p}`, { method: m, headers: { Authorization: `Ghost ${adminJwt()}`, 'Accept-Version': 'v6.0', 'X-Forwarded-Proto': 'https', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000) }).then((r) => r.json().then((j) => [r.status, j]));
// --- Continue with Google: verify the Google ID token, upsert the member (email is verified by Google, so subscribe them), mint a sign-in URL ---
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const NEWSLETTER_ID = process.env.GHOST_NEWSLETTER_ID || '6afda7bc4d15660001e2b1df';
async function google(credential) {
  if (!GOOGLE_CLIENT_ID) return [503, { error: 'Google sign-in is not set up yet.' }];
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(String(credential || ''))}`, { signal: AbortSignal.timeout(8000) });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || t.aud !== GOOGLE_CLIENT_ID || !['accounts.google.com', 'https://accounts.google.com'].includes(t.iss) || String(t.email_verified) !== 'true' || !t.email) return [401, { error: 'Google did not confirm that address. Try the email code instead.' }];
  const email = String(t.email).toLowerCase(), name = String(t.given_name || t.name || '').slice(0, 80);
  const [, found] = await admin('GET', `/members/?filter=${encodeURIComponent(`email:'${email.replace(/'/g, '')}'`)}&limit=1`);
  let id = found.members?.[0]?.id;
  if (!id) {
    const [st, j] = await admin('POST', '/members/', { members: [{ email, ...(name ? { name } : {}), newsletters: [{ id: NEWSLETTER_ID }], labels: [{ name: 'joined-with-google' }] }] });
    if (st >= 300) return [400, { error: 'Could not create your account. Try the email code.' }];
    id = j.members[0].id;
  }
  const [st2, u] = await admin('GET', `/members/${id}/signin_urls/`);
  const url = u.member_signin_urls?.[0]?.url;
  if (st2 >= 300 || !url) return [500, { error: 'Could not sign you in. Try the email code.' }];
  return [200, { url }];
}
const joinHits = new Map(); let joinDay = '', joinCount = 0;
async function join(ip, email, name) {
  const now = Date.now(), h = joinHits.get(ip) || [0, now]; if (now - h[1] > 3600e3) { h[0] = 0; h[1] = now; } h[0]++; joinHits.set(ip, h);
  if (h[0] > 8) return [429, { error: 'Too many tries. Wait a little and try again.' }];
  const d = new Date().toISOString().slice(0, 10); if (d !== joinDay) { joinDay = d; joinCount = 0; } if (++joinCount > 500) return [429, { error: 'Busy, try later.' }];
  email = String(email || '').trim().toLowerCase(); name = String(name || '').trim().slice(0, 80);
  if (!/^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,}$/i.test(email)) return [400, { error: 'That email address does not look right.' }];
  const [, found] = await admin('GET', `/members/?filter=${encodeURIComponent(`email:'${email.replace(/'/g, "")}'`)}&limit=1`);
  if (!found.members?.length) {
    const [st, j] = await admin('POST', '/members/', { members: [{ email, ...(name ? { name } : {}), newsletters: [], labels: [{ name: 'joined-with-code' }] }] });
    if (st >= 300) return [400, { error: 'Could not start your sign-up. Try again.' }];
    step('member_new');
  }
  return [200, { ok: true }];
}

const DIR = process.env.POLL_DIR || '/data', FILE = `${DIR}/polls.json`, PORT = Number(process.env.PORT || 2370);
const MAX_POLLS = 500, MAX_OPTS = 6;
// Only poll/quiz ids that exist in the articles (allowed.json, written by scripts/poll-ids.mjs); health-check for the theme probe.
let ALLOWED = null; const reloadAllowed = () => { try { ALLOWED = new Set([...JSON.parse(fs.readFileSync(process.env.POLL_ALLOWED || '/app/allowed.json', 'utf8')), 'health-check']); } catch {} };
reloadAllowed(); setInterval(reloadAllowed, 60e3).unref(); // the desk adds new poll ids as agent003 drafts
let db = { polls: {} }; try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
let dirty = false;
setInterval(() => { if (!dirty) return; dirty = false; fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(db)); fs.renameSync(`${FILE}.tmp`, FILE); }, 2000).unref();
let saltDay = '', salt = '', seen = new Set();
function voterKey(ip, id) { const d = new Date().toISOString().slice(0, 10); if (d !== saltDay) { saltDay = d; salt = crypto.randomBytes(16).toString('hex'); seen = new Set(); } return crypto.createHmac('sha256', salt).update(`${ip}|${id}`).digest('hex'); }
const hits = new Map(); // ip -> [count, windowStart] ; 30 votes / 10 min / ip
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (now - h[1] > 600e3) hits.delete(k); }, 600e3).unref();
function limited(ip) { const now = Date.now(), h = hits.get(ip) || [0, now]; if (now - h[1] > 600e3) { h[0] = 0; h[1] = now; } h[0]++; hits.set(ip, h); return h[0] > 30; }
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': 'https://genxlinked.com' }); res.end(JSON.stringify(obj)); };
const view = (id) => { const p = db.polls[id] || { counts: [] }; return { id, counts: p.counts, total: p.counts.reduce((a, b) => a + b, 0) }; };
// --- Visits: one line per page load, sent by the theme (navigator.sendBeacon) unless the browser asks not to be tracked.
// Kept: time, path, referring host, ?ref= tag, country (Cloudflare), phone-or-not, member-or-not. No IP, no cookie, no visitor id,
// so a reload counts again: this measures interest, not people. Files /data/hits/<day>.jsonl, kept 90 days.
// GET /gxl-api/stats?days=N answers only internal callers (no Cloudflare header): the desk and the operator.
const HITS = `${DIR}/hits`; try { fs.mkdirSync(HITS, { recursive: true }); } catch {}
// Join funnel: how many times each step happened, counted on the server only. A line is {t, s}: no address, no IP, no id.
//   open = the join box asked for its settings (it does that when it opens); join_ok / join_bad / join_limited = what
//   /gxl-api/join answered; member_new = it created a member; google_ok / google_fail = Continue with Google.
// The code steps happen between the browser and Ghost; scripts/join-steps.sh counts them from Ghost's own request log
// into /data/funnel/ghost-steps.json ({day: {code_sent, code_ok, subscribed}}).
const BOT = /bot|crawl|spider|slurp|preview|headless|python|curl|wget|facebookexternalhit|embedly|monitor/i;
const FUNNEL = `${DIR}/funnel`; try { fs.mkdirSync(FUNNEL, { recursive: true }); } catch {}
function step(s, req) { if (req && BOT.test(req.headers['user-agent'] || '')) return; const t = new Date().toISOString(); fs.appendFile(`${FUNNEL}/${t.slice(0, 10)}.jsonl`, JSON.stringify({ t, s }) + '\n', () => {}); }
function funnel(days) {
  const since = new Date(Date.now() - days * 86400e3).toISOString().slice(0, 10), byDay = {}, total = {};
  const add = (d, k, n) => { (byDay[d] ||= {})[k] = (byDay[d][k] || 0) + n; total[k] = (total[k] || 0) + n; };
  try { for (const f of fs.readdirSync(FUNNEL).filter((x) => /^\d{4}-\d\d-\d\d\.jsonl$/.test(x) && x.slice(0, 10) >= since)) for (const l of fs.readFileSync(`${FUNNEL}/${f}`, 'utf8').split('\n')) { if (!l) continue; try { add(f.slice(0, 10), JSON.parse(l).s, 1); } catch {} } } catch {}
  try { const g = JSON.parse(fs.readFileSync(`${FUNNEL}/ghost-steps.json`, 'utf8')); for (const [d, v] of Object.entries(g)) if (d >= since) for (const [k, n] of Object.entries(v)) add(d, k, Number(n) || 0); } catch {}
  return { total, byDay, steps: 'open -> join_ok (member_new if first time) -> code_sent -> code_ok -> subscribed; google_ok is the other way in', note: 'server-side counts, no visitor data; open and join_* count from 2026-12-03, the code steps from Ghost\'s log' };
}
const hitRate = new Map(); setInterval(() => hitRate.clear(), 600e3).unref();
function hit(req, j) {
  const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || ''); const n = (hitRate.get(ip) || 0) + 1; hitRate.set(ip, n); if (n > 120) return;
  const p = String(j.p || ''), r = String(j.r || '').toLowerCase(), tag = String(j.t || '').toLowerCase();
  if (!/^\/[a-z0-9\-\/]{0,160}$/.test(p) || p.startsWith('/ghost')) return;
  const line = { t: new Date().toISOString(), p, ...(/^[a-z0-9.-]{3,100}$/.test(r) && r !== 'genxlinked.com' && r !== 'www.genxlinked.com' ? { r } : {}), ...(/^[a-z0-9-]{1,40}$/.test(tag) ? { tag } : {}),
    c: String(req.headers['cf-ipcountry'] || '').slice(0, 2) || undefined, mob: j.mob ? 1 : undefined, mem: j.mem ? 1 : undefined, bot: BOT.test(req.headers['user-agent'] || '') ? 1 : undefined };
  fs.appendFile(`${HITS}/${line.t.slice(0, 10)}.jsonl`, JSON.stringify(line) + '\n', () => {});
}
// Leaving a page (agent003 445db9ec48): the page says once how long it was open (a = under 10 s, b = 10 to 60 s, c = over 60 s) and
// whether a join prompt was ever half on screen. Stored as one line {t, p, d, j}: no address, no id, no referrer. Members and bots are
// left out, so the counts are about readers who could still join.
const LEAVES = `${DIR}/leaves`; try { fs.mkdirSync(LEAVES, { recursive: true }); } catch {}
function leave(req, j) {
  const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || ''); const n = (hitRate.get(`l:${ip}`) || 0) + 1; hitRate.set(`l:${ip}`, n); if (n > 120) return;
  const p = String(j.p || ''); if (!/^\/[a-z0-9\-\/]{0,160}$/.test(p) || p.startsWith('/ghost') || !/^[abc]$/.test(String(j.d)) || j.mem || BOT.test(req.headers['user-agent'] || '')) return;
  fs.appendFile(`${LEAVES}/${new Date().toISOString().slice(0, 10)}.jsonl`, JSON.stringify({ t: new Date().toISOString(), p, d: j.d, j: j.j ? 1 : 0 }) + '\n', () => {});
}
function leaves(days) {
  const since = new Date(Date.now() - days * 86400e3).toISOString(); const all = { left: 0, under10s: 0, s10to60: 0, over60s: 0, joinPromptSeen: 0 }, byPath = {};
  let files = []; try { files = fs.readdirSync(LEAVES).filter((f) => f.slice(0, 10) >= since.slice(0, 10)).sort(); } catch {}
  for (const f of files) for (const l of fs.readFileSync(`${LEAVES}/${f}`, 'utf8').split('\n')) { if (!l) continue; let e; try { e = JSON.parse(l); } catch { continue; } if (e.t < since) continue;
    for (const o of [all, (byPath[e.p] ??= { left: 0, under10s: 0, s10to60: 0, over60s: 0, joinPromptSeen: 0 })]) { o.left++; o[e.d === 'a' ? 'under10s' : e.d === 'b' ? 's10to60' : 'over60s']++; if (e.j) o.joinPromptSeen++; } }
  return { ...all, byPath: Object.fromEntries(Object.entries(byPath).sort((a, b) => b[1].left - a[1].left).slice(0, 15)), since: '2026-12-08', note: 'one count per page left (tab closed, hidden or navigated away); not every browser sends it, so left is lower than visits. joinPromptSeen = a join link or the first-screen form was at least half on screen at some point.' };
}
function pruneHits() { const cut = new Date(Date.now() - 90 * 86400e3).toISOString().slice(0, 10); try { for (const f of fs.readdirSync(HITS)) if (f.slice(0, 10) < cut) fs.unlinkSync(`${HITS}/${f}`); } catch {} }
pruneHits(); setInterval(pruneHits, 86400e3).unref();
function stats(days) {
  const since = new Date(Date.now() - days * 86400e3).toISOString(); const out = { days, visits: 0, members: 0, bots: 0, byTag: {}, byRef: {}, byCountry: {}, byPath: {} };
  const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };
  let files = []; try { files = fs.readdirSync(HITS).filter((f) => f.slice(0, 10) >= since.slice(0, 10)).sort(); } catch {}
  for (const f of files) for (const l of fs.readFileSync(`${HITS}/${f}`, 'utf8').split('\n')) { if (!l) continue; let e; try { e = JSON.parse(l); } catch { continue; } if (e.t < since) continue;
    if (e.bot || e.tag === 'selftest') { out.bots++; continue; } if (e.mem) { out.members++; continue; }
    out.visits++; inc(out.byPath, e.p); if (e.tag) inc(out.byTag, e.tag); if (e.r) inc(out.byRef, e.r); if (e.c) inc(out.byCountry, e.c); }
  const top = (o, n) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n));
  return { ...out, byTag: top(out.byTag, 30), byRef: top(out.byRef, 30), byCountry: top(out.byCountry, 20), byPath: top(out.byPath, 30), join: funnel(days), reading: leaves(days), note: 'visits = non-member, non-bot page loads; a reload counts again' };
}
http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.split('?')[0] === '/gxl-api/hit') {
    let body = ''; req.on('data', (c) => { body += c; if (body.length > 600) req.destroy(); });
    req.on('end', () => { try { hit(req, JSON.parse(body || '{}')); } catch {} res.writeHead(204, { 'cache-control': 'no-store' }); res.end(); });
    return;
  }
  // Desk door (2026-12-08): agent003 runs inside its Rakazo computer on another machine and can no longer reach gxl-desk on this
  // VM's private network. /gxl-api/dp/desk/<path> is passed to the desk unchanged; the desk checks its own bearer token, as before.
  // No token, no pass; bodies up to 2 MB (a draft with its markdown); 120 calls per address per 10 minutes.
  if (req.url.startsWith('/gxl-api/dp/desk/') || req.url.split('?')[0] === '/gxl-api/dp/desk') {
    const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || ''); const n = (hitRate.get(`d:${ip}`) || 0) + 1; hitRate.set(`d:${ip}`, n);
    const auth = String(req.headers.authorization || ''), path = req.url.slice('/gxl-api/dp'.length);
    if (!/^Bearer \S{20,}$/.test(auth) || n > 120 || !/^\/desk(\/[A-Za-z0-9._~\-\/]*)?(\?[A-Za-z0-9._~\-=&%+]*)?$/.test(path)) return send(res, auth ? 429 : 401, { error: auth ? 'slow down or bad path' : 'unauthorized' });
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 2e6) req.destroy(); else chunks.push(c); });
    req.on('end', async () => {
      try {
        const r = await fetch(`${process.env.DESK_INTERNAL_URL || 'http://gxl-desk:2380'}${path}`, { method: req.method, headers: { authorization: auth, 'content-type': req.headers['content-type'] || 'application/json' }, ...(req.method === 'GET' || req.method === 'HEAD' ? {} : { body: Buffer.concat(chunks) }), signal: AbortSignal.timeout(170000) });
        const buf = Buffer.from(await r.arrayBuffer()); res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' }); res.end(buf);
      } catch (e) { send(res, 502, { error: `the desk did not answer: ${String(e.message).slice(0, 100)}` }); }
    });
    return;
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/gxl-api/leave') {
    let body = ''; req.on('data', (c) => { body += c; if (body.length > 400) req.destroy(); });
    req.on('end', () => { try { leave(req, JSON.parse(body || '{}')); } catch {} res.writeHead(204, { 'cache-control': 'no-store' }); res.end(); });
    return;
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/gxl-api/stats') {
    if (req.headers['cf-connecting-ip'] || req.headers['cf-ray']) return send(res, 404, { error: 'not found' });
    const d = Math.min(90, Math.max(1, Number(new URL(req.url, 'http://x').searchParams.get('days')) || 7)); return send(res, 200, stats(d));
  }
  if (req.method === 'GET' && /^\/gxl-api\/feed\/substack(-next)?\.xml(\?.*)?$/.test(req.url)) {
    const f = req.url.includes('substack-next') ? 'substack-next.xml' : 'substack.xml'; // -next = one-off batch built by hand for Arun
    try { const body = fs.readFileSync(`${DIR}/${f}`); res.writeHead(200, { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'max-age=300' }); return res.end(body); }
    catch { res.writeHead(503); return res.end('feed not built yet'); }
  }
  if (req.method === 'GET' && req.url.split('?')[0] === '/gxl-api/config') { step('open', req); return send(res, 200, { googleClientId: GOOGLE_CLIENT_ID || null }); }
  if (req.method === 'POST' && req.url.split('?')[0] === '/gxl-api/google') {
    const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || ''), now = Date.now(), h = joinHits.get('g:' + ip) || [0, now];
    if (now - h[1] > 3600e3) { h[0] = 0; h[1] = now; } h[0]++; joinHits.set('g:' + ip, h); if (h[0] > 20) return send(res, 429, { error: 'Too many tries.' });
    let body = ''; req.on('data', (c) => { body += c; if (body.length > 8000) req.destroy(); });
    req.on('end', async () => { try { const j = JSON.parse(body || '{}'); const [st, out] = await google(j.credential); step(st === 200 ? 'google_ok' : 'google_fail', req); send(res, st, out); } catch (e) { send(res, 400, { error: 'Bad request' }); } });
    return;
  }
  if (req.method === 'POST' && req.url.split('?')[0] === '/gxl-api/join') {
    const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '');
    let body = ''; req.on('data', (c) => { body += c; if (body.length > 2000) req.destroy(); });
    req.on('end', async () => { try { const j = JSON.parse(body || '{}'); const [st, out] = await join(ip, j.email, j.name); step(st === 200 ? 'join_ok' : st === 429 ? 'join_limited' : 'join_bad', req); send(res, st, out); } catch (e) { send(res, 400, { error: 'Bad request' }); } });
    return;
  }
  const m = req.url.match(/^\/gxl-api\/poll\/([a-z0-9-]{3,64})\/?$/);
  if (!m) return send(res, 404, { error: 'not found' });
  const id = m[1];
  if (ALLOWED && !ALLOWED.has(id)) return send(res, 404, { error: 'no such poll' });
  if (req.method === 'GET') return send(res, 200, view(id));
  if (id === 'health-check') return send(res, 405, { error: 'read only' });
  if (req.method !== 'POST') return send(res, 405, { error: 'method' });
  const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '');
  if (limited(ip)) return send(res, 429, { error: 'slow down' });
  let body = ''; req.on('data', (c) => { body += c; if (body.length > 200) req.destroy(); });
  req.on('end', () => {
    let i; try { i = JSON.parse(body).i; } catch { return send(res, 400, { error: 'bad body' }); }
    if (!Number.isInteger(i) || i < 0 || i >= MAX_OPTS) return send(res, 400, { error: 'bad option' });
    if (!db.polls[id]) { if (Object.keys(db.polls).length >= MAX_POLLS) return send(res, 400, { error: 'too many polls' }); db.polls[id] = { counts: [] }; }
    const k = voterKey(ip, id);
    if (!seen.has(k)) { seen.add(k); const c = db.polls[id].counts; while (c.length <= i) c.push(0); c[i]++; dirty = true; }
    send(res, 200, view(id));
  });
}).listen(PORT, () => console.log(`poll on ${PORT}`));
