#!/usr/bin/env node
// IndexNow for genxlinked.com (Bing, and through it DuckDuckGo, Yahoo, Copilot, ChatGPT search; Google does not read it).
// Host cron on .101, hourly: reads the public sitemap, submits every URL that is new or whose lastmod changed since the last
// run, and remembers what it sent. So a desk publish, a scheduled post and an edit in Ghost admin are all pinged within the hour.
// The key is the name of the one 32-hex .txt file in the theme root (public by design: Ghost serves it at /<key>.txt).
//   node indexnow.mjs            submit what changed        node indexnow.mjs --status   what was sent, no network write
import fs from 'node:fs';
import path from 'node:path';
const HOST = 'genxlinked.com', ROOT = `https://${HOST}`;
const DIR = process.env.GXL_INDEXNOW_STATE || '/home/ubuntu/a9n9/state/gxl-indexnow', STATE = `${DIR}/sent.json`;
const theme = path.join(path.dirname(new URL(import.meta.url).pathname), '../theme/genxlinked');
const key = fs.readdirSync(theme).map((f) => /^([0-9a-f]{32})\.txt$/.exec(f)?.[1]).find(Boolean);
const say = (o) => console.log(new Date().toISOString(), JSON.stringify(o));
if (!key) { say({ ok: false, error: 'no key file in the theme root' }); process.exit(1); }
fs.mkdirSync(DIR, { recursive: true });
const sent = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
if (process.argv.includes('--status')) { say({ ok: true, urlsSent: Object.keys(sent).length, lastSubmit: Object.values(sent).map((v) => v.at).sort().pop() ?? null }); process.exit(0); }
const get = async (u) => { const r = await fetch(u, { headers: { 'user-agent': 'genxlinked-indexnow/1' }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`${u} ${r.status}`); return r.text(); };
const locs = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => ({ loc: /<loc>([^<]+)<\/loc>/.exec(m[1])?.[1]?.trim(), lastmod: /<lastmod>([^<]+)<\/lastmod>/.exec(m[1])?.[1]?.trim() ?? '' })).filter((x) => x.loc);
try {
  if ((await get(`${ROOT}/${key}.txt`)).trim() !== key) throw new Error('the key file on the site does not match');
  const index = await get(`${ROOT}/sitemap.xml`); let urls = locs(index, 'url');
  for (const s of locs(index, 'sitemap')) if (s.loc.startsWith(`${ROOT}/`)) urls.push(...locs(await get(s.loc), 'url'));
  urls = urls.filter((u) => u.loc.startsWith(`${ROOT}/`));
  if (!urls.length) throw new Error('the sitemap lists no URLs');
  const due = urls.filter((u) => sent[u.loc]?.lastmod !== u.lastmod).slice(0, 500);
  if (!due.length) { say({ ok: true, inSitemap: urls.length, submitted: 0 }); process.exit(0); }
  const r = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host: HOST, key, keyLocation: `${ROOT}/${key}.txt`, urlList: due.map((u) => u.loc) }), signal: AbortSignal.timeout(30000) });
  if (r.status !== 200 && r.status !== 202) throw new Error(`indexnow answered ${r.status} ${(await r.text()).slice(0, 200)}`);
  const at = new Date().toISOString(); for (const u of due) sent[u.loc] = { lastmod: u.lastmod, at };
  fs.writeFileSync(STATE, JSON.stringify(sent, null, 1));
  say({ ok: true, inSitemap: urls.length, submitted: due.length, indexnowStatus: r.status });
} catch (e) { say({ ok: false, error: e.message }); process.exit(1); }
