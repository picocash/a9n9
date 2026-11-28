import { createHash } from 'node:crypto';
import { Actor, log } from 'apify';
import { findClaim, htmlToText } from './match.js';

const MAX_CHECKS = 500, MAX_BYTES = 8 * 1024 * 1024;
await Actor.init();
const input = (await Actor.getInput()) ?? {};
const checks = Array.isArray(input.checks) ? input.checks : [];
const threshold = Math.min(100, Math.max(50, Number(input.closeMatchThreshold) || 80));
if (!checks.length) await Actor.fail('Give at least one item in "checks": { "url": "https://…", "claim": "the exact text said to be on that page" }');
if (checks.length > MAX_CHECKS) await Actor.fail(`At most ${MAX_CHECKS} checks per run; split the list.`);

const pages = new Map(); // one fetch per URL per run
async function page(url) {
  if (pages.has(url)) return pages.get(url);
  const p = (async () => {
    const fetchedAt = new Date().toISOString();
    try {
      const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(45000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; ClaimSourceChecker/0.1; +https://apify.com)', accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5' } });
      const type = (r.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      const buf = Buffer.from(await r.arrayBuffer());
      const base = { httpStatus: r.status, finalUrl: r.url, contentType: type, bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), fetchedAt };
      if (buf.length > MAX_BYTES) return { ...base, error: `the page is larger than ${MAX_BYTES / 1048576} MB` };
      if (r.status >= 400) return { ...base, error: `the server answered ${r.status}` };
      if (type && !/^(text\/|application\/(json|xml|xhtml\+xml|ld\+json))/.test(type)) return { ...base, error: `content type ${type} is not text (PDF and images are not read yet)` };
      const body = buf.toString('utf8');
      return { ...base, text: /html|xml/.test(type) || /^\s*</.test(body) ? htmlToText(body) : body };
    } catch (e) { return { httpStatus: null, finalUrl: null, contentType: null, bytes: 0, sha256: null, fetchedAt, error: e.name === 'TimeoutError' ? 'the page did not answer in 45 seconds' : `fetch failed: ${e.cause?.code ?? e.message}` }; }
  })();
  pages.set(url, p); return p;
}

const tally = {};
for (const [i, c] of checks.entries()) {
  const url = String(c?.url ?? '').trim(); const claim = String(c?.claim ?? '').trim();
  let row;
  if (!/^https?:\/\//i.test(url) || !claim) row = { verdict: 'invalid_input', note: 'each check needs a http(s) "url" and a non-empty "claim"', score: 0, matched: null };
  else {
    const pg = await page(url); const { text, error, ...meta } = pg;
    row = error ? { verdict: 'source_unreachable', note: error, score: 0, matched: null, ...meta } : { ...findClaim(text, claim, threshold), ...meta };
    // A check is charged only when the page was actually read.
    if (!error) await Actor.charge({ eventName: 'claim-checked' });
  }
  tally[row.verdict] = (tally[row.verdict] ?? 0) + 1;
  await Actor.pushData({ index: i, url, claim, ...row });
}
log.info(`Checked ${checks.length} claim(s) against ${pages.size} page(s): ${JSON.stringify(tally)}`);
await Actor.setValue('SUMMARY', { checks: checks.length, pages: pages.size, verdicts: tally, closeMatchThreshold: threshold, finishedAt: new Date().toISOString() });
await Actor.exit();
