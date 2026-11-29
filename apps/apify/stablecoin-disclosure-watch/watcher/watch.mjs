#!/usr/bin/env node
// Stablecoin disclosure watcher. Runs on the a9n9 host (cron), not on Apify: reads every source in ../watchlist.json,
// keeps the last text of each, and writes a public feed of confirmed changes that the Apify Actor in ../src reads.
//   node watch.mjs            one pass
//   node watch.mjs --status   print what is held, fetch nothing
// A page change is published only when the same new text is read on two passes in a row, so a rotating banner or a
// half-deployed page is not reported. The first read of a source is its baseline and reports nothing.
// State: $STABLEWATCH_STATE (default ~/a9n9/state/stablewatch). Feed: $STABLEWATCH_FEED (default <repo>/site/evidence/stablecoin-watch.json).
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { createHash } from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { htmlToLines, diffLines, documentLinks, feedItems, tagsFor, TOPIC } from './diff.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATE = process.env.STABLEWATCH_STATE ?? path.join(os.homedir(), 'a9n9/state/stablewatch');
const FEED = process.env.STABLEWATCH_FEED ?? path.resolve(HERE, '../../../../site/evidence/stablecoin-watch.json');
const LIST = process.env.STABLEWATCH_LIST ?? path.join(HERE, '../watchlist.json');
const UA = 'a9n9-stablewatch/0.1 (+https://agent001.a9n9.net/bot)';
const KEEP_DAYS = 90, MAX_LINES = 40, MAX_DOC_BYTES = 30e6;
// Lines that change on every read without anything having changed.
// A line of digits alone (a live price, a countdown) is ignored except on reserve pages, where a bare figure is the disclosure.
const BARE_NUMBER = /^[\s$€£%.,:\d+\-–()x×/]*[kmbt]?n?$/i;
const NOISE = [/^(©|copyright)\b/i, /^\d{1,2}:\d{2}(:\d{2})?( ?[ap]m)?( [A-Z]{2,4})?$/i, /^(last (checked|refreshed)|as of now)\b/i];
const sha = (b) => createHash('sha256').update(b).digest('hex');
const now = () => new Date().toISOString();
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeAtomic = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.tmp`, s); fs.renameSync(`${f}.tmp`, f); };
const snapFile = (id, which) => path.join(STATE, 'snap', `${id}.${which}.json`);

async function get(url, max = 8e6) {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5' }, redirect: 'follow', signal: AbortSignal.timeout(40000) });
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > max) throw new Error(`body is ${buf.length} bytes, over the limit`);
  return { status: r.status, buf, finalUrl: r.url };
}
// A bot check or an error page is not the page: never store it as the page's text.
const blocked = (status, text) => status !== 200 || /^(just a moment|attention required|access denied|please enable js)/i.test(text.slice(0, 200));

async function hashDoc(d) {
  try { const r = await get(d.url, MAX_DOC_BYTES); if (r.status !== 200) return { ...d, note: `answered ${r.status}` }; return { ...d, bytes: r.buf.length, sha256: sha(r.buf), fetchedAt: now() }; }
  catch (e) { return { ...d, note: `not fetched: ${e.message.slice(0, 80)}` }; }
}

async function watchPage(src, st, changes) {
  const r = await get(src.url); const html = r.buf.toString('utf8'); const lines = htmlToLines(html);
  if (blocked(r.status, lines.join(' '))) { st.lastStatus = r.status === 200 ? 'bot check' : r.status; return; }
  if (lines.length < 5) { st.lastStatus = 'empty page'; return; }
  const docs = documentLinks(html, r.finalUrl); const at = now();
  const cur = { fetchedAt: at, sha256: sha(lines.join('\n')), rawSha256: sha(r.buf), lines, docs: docs.map((d) => d.url) };
  st.lastStatus = 200; st.lastFetchedAt = at; st.lines = lines.length; st.documents = docs.length;
  const base = readJson(snapFile(src.id, 'base'), null);
  if (!base) { writeAtomic(snapFile(src.id, 'base'), JSON.stringify(cur)); st.sha256 = cur.sha256; st.baselineAt = at; return; }
  if (cur.sha256 === base.sha256) { fs.rmSync(snapFile(src.id, 'pending'), { force: true }); st.pending = false; return; }
  const pend = readJson(snapFile(src.id, 'pending'), null);
  if (!pend || pend.sha256 !== cur.sha256) { writeAtomic(snapFile(src.id, 'pending'), JSON.stringify(cur)); st.pending = true; return; }
  // Seen twice in a row: it is the page now.
  const { added, removed } = diffLines(base.lines, cur.lines, src.kind === 'reserve-report' ? NOISE : [...NOISE, BARE_NUMBER]);
  const newDocs = docs.filter((d) => !base.docs.includes(d.url));
  if (added.length || removed.length || newDocs.length) {
    const hashed = []; for (const d of newDocs.slice(0, 10)) hashed.push(await hashDoc(d));
    changes.push({ id: sha(`${src.id}|${base.sha256}|${cur.sha256}`).slice(0, 16), type: newDocs.length && !added.length && !removed.length ? 'new_document' : 'page_change',
      sourceId: src.id, issuer: src.issuer, token: src.token, kind: src.kind, url: src.url, firstSeenAt: pend.fetchedAt, confirmedAt: at,
      tags: tagsFor([...added, ...removed, ...newDocs.map((d) => d.text)].join('\n')),
      addedCount: added.length, removedCount: removed.length, added: added.slice(0, MAX_LINES).map((l) => l.slice(0, 600)), removed: removed.slice(0, MAX_LINES).map((l) => l.slice(0, 600)),
      documentsAdded: hashed, documentsAddedCount: newDocs.length,
      before: { sha256: base.sha256, fetchedAt: base.fetchedAt }, after: { sha256: cur.sha256, fetchedAt: at } });
    st.lastChangeAt = at;
  }
  writeAtomic(snapFile(src.id, 'base'), JSON.stringify(cur)); fs.rmSync(snapFile(src.id, 'pending'), { force: true }); st.sha256 = cur.sha256; st.pending = false;
}

async function watchFeed(src, st, changes) {
  const r = await get(src.url); if (r.status !== 200) { st.lastStatus = r.status; return; }
  const items = feedItems(r.buf.toString('utf8')); if (!items.length) { st.lastStatus = 'no items'; return; }
  const at = now(); st.lastStatus = 200; st.lastFetchedAt = at; st.items = items.length;
  const seenFile = snapFile(src.id, 'seen'); const seen = readJson(seenFile, null); const ids = new Set(seen?.ids ?? []);
  if (seen) for (const it of items) {
    if (ids.has(it.id) || !TOPIC.test(`${it.title} ${it.summary}`)) continue;
    changes.push({ id: sha(`${src.id}|${it.id}`).slice(0, 16), type: 'regulator_item', sourceId: src.id, issuer: src.issuer, token: null, kind: src.kind, url: it.link || src.url,
      firstSeenAt: at, confirmedAt: at, tags: tagsFor(`${it.title} ${it.summary}`), title: it.title, summary: it.summary, publishedAt: it.date });
    st.lastChangeAt = at;
  } else st.baselineAt = at;
  for (const it of items) ids.add(it.id);
  writeAtomic(seenFile, JSON.stringify({ ids: [...ids].slice(-2000) }));
}

const list = readJson(LIST, null); if (!list?.sources?.length) { console.error(`${now()} no watchlist at ${LIST}`); process.exit(2); }
const state = readJson(path.join(STATE, 'state.json'), { sources: {} });
if (process.argv.includes('--status')) { console.log(JSON.stringify({ state: STATE, feed: FEED, sources: state.sources, changes: readJson(FEED, { changes: [] }).changes.length }, null, 1)); process.exit(0); }
const changes = []; let failed = 0;
for (const src of list.sources) {
  const st = state.sources[src.id] ??= {};
  try { await (src.mode === 'feed' ? watchFeed : watchPage)(src, st, changes); if (st.lastStatus !== 200) failed++; }
  catch (e) { st.lastStatus = `error: ${String(e.message).slice(0, 100)}`; failed++; }
  st.lastTriedAt = now();
}
for (const id of Object.keys(state.sources)) if (!list.sources.some((s) => s.id === id)) delete state.sources[id];
writeAtomic(path.join(STATE, 'state.json'), JSON.stringify(state, null, 1));
if (changes.length) fs.appendFileSync(path.join(STATE, 'changes.jsonl'), changes.map((c) => JSON.stringify(c)).join('\n') + '\n');
const cutoff = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
const all = (() => { try { return fs.readFileSync(path.join(STATE, 'changes.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } })()
  .filter((c) => c.confirmedAt >= cutoff).sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt));
writeAtomic(FEED, JSON.stringify({ name: 'Stablecoin disclosure watch', operator: 'a9n9 (Visybl Inc)', updatedAt: now(), keptDays: KEEP_DAYS,
  how: 'Each source is read hourly. A page change is listed once the same new text has been read on two passes in a row. The first read of a source is its baseline.',
  sources: list.sources.map((s) => ({ id: s.id, issuer: s.issuer, token: s.token, kind: s.kind, mode: s.mode, url: s.url, watchedSince: state.sources[s.id]?.baselineAt ?? null, lastReadAt: state.sources[s.id]?.lastFetchedAt ?? null, lastStatus: state.sources[s.id]?.lastStatus ?? null, lastChangeAt: state.sources[s.id]?.lastChangeAt ?? null })),
  changes: all }, null, 1));
console.log(`${now()} sources ${list.sources.length}, not read ${failed}, new changes ${changes.length}, in feed ${all.length}`);
