import { Actor, log } from 'apify';

// The watching is done by the operator's own watcher (see ../watcher), which reads every source hourly and publishes
// confirmed changes. This Actor returns the part of that record you ask for and charges per change returned.
const FEED = process.env.STABLEWATCH_FEED_URL ?? 'https://agent001.a9n9.net/evidence/stablecoin-watch.json';
const KINDS = ['reserve-report', 'terms', 'product', 'guidance', 'regulator-feed'];

await Actor.init();
const input = (await Actor.getInput()) ?? {};
const days = Math.min(90, Math.max(1, Number(input.days) || 7));
const lower = (a) => (Array.isArray(a) ? a : []).map((s) => String(s).trim().toLowerCase()).filter(Boolean);
const who = lower(input.issuersOrTokens), kinds = lower(input.kinds).filter((k) => KINDS.includes(k)), tags = lower(input.tags);

let feed;
try { const r = await fetch(FEED, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); feed = await r.json(); }
catch (e) { await Actor.fail(`The change record could not be read (${e.message}); nothing was charged. Try again later.`); }

const since = new Date(Date.now() - days * 864e5).toISOString();
const staleHours = Math.round((Date.now() - Date.parse(feed.updatedAt)) / 36e5);
const match = (c) => c.confirmedAt >= since
  && (!who.length || who.includes(String(c.issuer).toLowerCase()) || who.includes(String(c.token ?? '').toLowerCase()))
  && (!kinds.length || kinds.includes(c.kind))
  && (!tags.length || (c.tags ?? []).some((t) => tags.includes(t)));
const changes = (feed.changes ?? []).filter(match);
for (const c of changes) { await Actor.pushData(c); await Actor.charge({ eventName: 'change-returned' }); }

const sources = (feed.sources ?? []).filter((s) => (!who.length || who.includes(String(s.issuer).toLowerCase()) || who.includes(String(s.token ?? '').toLowerCase())) && (!kinds.length || kinds.includes(s.kind)));
await Actor.setValue('SUMMARY', { since, days, filters: { issuersOrTokens: who, kinds, tags }, changes: changes.length,
  byType: changes.reduce((o, c) => ({ ...o, [c.type]: (o[c.type] ?? 0) + 1 }), {}),
  recordUpdatedAt: feed.updatedAt, recordAgeHours: staleHours, ...(staleHours > 6 ? { warning: `The record was last updated ${staleHours} hours ago; recent changes may be missing.` } : {}),
  sourcesWatched: sources, how: feed.how, finishedAt: new Date().toISOString() });
if (staleHours > 6) log.warning(`The change record is ${staleHours} hours old.`);
log.info(`${changes.length} change(s) since ${since} across ${sources.length} watched source(s). Sources and their last read time are in the SUMMARY record (free).`);
await Actor.exit();
