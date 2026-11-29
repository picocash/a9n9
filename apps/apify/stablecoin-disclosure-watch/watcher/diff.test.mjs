import test from 'node:test'; import assert from 'node:assert/strict';
import { htmlToLines, diffLines, documentLinks, feedItems, tagsFor, TOPIC } from './diff.mjs';

test('htmlToLines: one line per block, scripts and head dropped, entities decoded', () => {
  const l = htmlToLines('<head><title>x</title></head><body><script>var a=1</script><h1>Reserves &amp; Transparency</h1><p>USDC is <b>100%</b> backed.</p><div> </div><li>Cash: $5.2B</li></body>');
  assert.deepEqual(l, ['Reserves & Transparency', 'USDC is 100% backed.', 'Cash: $5.2B']);
});
test('diffLines: a moved paragraph is not a change; an edited one is one added and one removed', () => {
  const a = ['Intro', 'Redemption fee is 0.1%.', 'Footer'], b = ['Footer', 'Intro', 'Redemption fee is 0.2%.'];
  assert.deepEqual(diffLines(a, b), { added: ['Redemption fee is 0.2%.'], removed: ['Redemption fee is 0.1%.'] });
  assert.deepEqual(diffLines(a, a), { added: [], removed: [] });
});
test('diffLines: repeated lines are counted, ignore patterns are skipped', () => {
  assert.deepEqual(diffLines(['x x', 'x x'], ['x x']), { added: [], removed: ['x x'] });
  assert.deepEqual(diffLines(['© 2026 Co'], ['© 2027 Co'], [/^©/]), { added: [], removed: [] });
});
test('documentLinks: PDFs and report links, absolute, deduplicated; ordinary links left out', () => {
  const d = documentLinks('<a href="/docs/oct-2026.pdf">October report</a><a href="/docs/oct-2026.pdf#p2">again</a><a href="/about">About</a><a class="x" href=\'https://cdn.example/r?id=9\'>Reserve Report</a><a href="mailto:a@b.c">m</a>', 'https://issuer.example/transparency');
  assert.deepEqual(d.map((x) => x.url), ['https://issuer.example/docs/oct-2026.pdf', 'https://cdn.example/r?id=9']);
  assert.equal(d[0].text, 'October report');
});
test('feedItems: RSS and Atom', () => {
  const rss = feedItems('<rss><channel><item><title><![CDATA[OCC Issues Stablecoin Bulletin]]></title><link>https://occ.example/b1</link><guid>b1</guid><pubDate>Wed, 25 Nov 2026 15:55:41 -0500</pubDate><description>About &lt;b&gt;payment stablecoins&lt;/b&gt;</description></item></channel></rss>');
  assert.equal(rss.length, 1); assert.equal(rss[0].id, 'b1'); assert.equal(rss[0].title, 'OCC Issues Stablecoin Bulletin'); assert.equal(rss[0].date, '2026-11-25T20:55:41.000Z'); assert.ok(TOPIC.test(rss[0].title));
  const atom = feedItems('<feed><entry><title>Rule</title><link href="https://x.example/1"/><id>tag:1</id><updated>2026-11-01T00:00:00Z</updated></entry></feed>');
  assert.deepEqual([atom[0].id, atom[0].link, atom[0].date], ['tag:1', 'https://x.example/1', '2026-11-01T00:00:00.000Z']);
});
test('tagsFor', () => {
  assert.deepEqual(tagsFor('Redemption fee rises to 10 bps'), ['redemption', 'fees']);
  assert.deepEqual(tagsFor('Reserves held in US Treasuries and repo'), ['reserves']);
  assert.deepEqual(tagsFor('Welcome'), []);
});
