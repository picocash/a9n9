import test from 'node:test'; import assert from 'node:assert/strict';
import { findClaim, htmlToText, numbersIn } from './match.js';
const page = htmlToText('<html><head><style>p{}</style><script>var x="revenue grew 99%"</script></head><body><h1>Q3&nbsp;results</h1><p>Revenue grew 12.5% to $4,200 million in the third quarter, the company said &ldquo;with confidence&rdquo;.</p><p>Net income was flat.</p></body></html>');
test('strips scripts and decodes entities', () => { assert.ok(!page.includes('99%')); assert.ok(page.includes('Q3 results')); });
test('exact text is found despite case and curly quotes', () => { const r = findClaim(page, 'the company said "with confidence"'); assert.equal(r.verdict, 'found'); assert.match(r.matched, /12\.5%/); });
test('reworded quote is a close match', () => { const r = findClaim(page, 'Revenue grew 12.5% to $4,200 million in the quarter, the company said'); assert.equal(r.verdict, 'close_match'); assert.ok(r.score >= 80); });
test('a changed figure is never a close match', () => { const r = findClaim(page, 'Revenue grew 21.5% to $4,200 million in the third quarter'); assert.equal(r.verdict, 'not_found'); assert.match(r.note, /21\.5%/); });
test('unrelated text is not found', () => { assert.equal(findClaim(page, 'The chief executive resigned on Tuesday after the vote').verdict, 'not_found'); });
test('numbers are read without thousands separators', () => { assert.deepEqual(numbersIn('$4,200 million and 12.5%'), ['4200', '12.5%']); });
