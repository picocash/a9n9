// Every birth year x country cell of the age-card table through the calculator's compute(). Run: node --test genxlinked/scripts/agecard.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { compute, Y0, Y1 } = require('../theme/genxlinked/assets/js/agecard.js');
const table = JSON.parse(fs.readFileSync(new URL('../theme/genxlinked/assets/data/age-card.json', import.meta.url), 'utf8'));
const codes = Object.keys(table.countries);

test('table: every row has one https source and exactly one rule per birth year', () => {
  assert.ok(typeof table.checked === 'string' && table.checked);
  for (const c of codes) for (const r of table.countries[c].rows) {
    assert.match(r.source, /^https:\/\//, `${c} ${r.id}`);
    for (let y = Y0; y <= Y1; y++) assert.equal(r.rules.filter((u) => u.born[0] <= y && y <= u.born[1]).length, 1, `${c} ${r.id} ${y}`);
    for (const u of r.rules) { assert.ok(u.age === null || Number.isInteger(u.age)); assert.ok(u.text); if (u.until != null) assert.ok(u.age !== null && u.until >= u.age); }
  }
});
test('every year x country cell computes, for this year and for 2060', () => {
  let cells = 0;
  for (const now of [2026, 2040, 2060]) for (const c of codes) for (let y = Y0; y <= Y1; y++) {
    const res = compute(table, y, c, now); cells++;
    assert.equal(res.rows.length, table.countries[c].rows.length, `${c} ${y}`);
    assert.equal(res.turns, now - y);
    for (const r of res.rows) {
      assert.ok(r.label && r.text && r.chip && r.when && r.source, `${c} ${y} ${r.id}`);
      assert.doesNotMatch(r.chip + r.when, /NaN|undefined|null/, `${c} ${y} ${r.id}`);
      if (r.age === null) { assert.equal(r.status, 'none'); continue; }
      assert.equal(r.year, y + r.age);
      if (r.status === 'ahead') assert.ok(r.year > now);
      if (r.status === 'open') assert.ok(r.year < now && (r.untilYear === null || now <= r.untilYear));
      if (r.status === 'past') assert.ok(r.last ? r.year < now : now > r.untilYear);
    }
  }
  assert.equal(cells, 3 * codes.length * 16);
});
test('known cells', () => {
  const row = (y, c, id, now = 2026) => compute(table, y, c, now).rows.find((r) => r.id === id);
  assert.deepEqual([row(1971, 'uk', 'state-pension').year, row(1979, 'uk', 'state-pension').year], [2038, 2047]);
  assert.equal(row(1966, 'uk', 'shingles').age, 65); assert.equal(row(1970, 'uk', 'shingles').age, 60);
  assert.equal(row(1971, 'ie', 'lung').status, 'none');
  assert.equal(row(1971, 'uk', 'bowel').chip, 'Open to you now');
  assert.equal(row(1971, 'uk', 'bowel').when, 'Ages 50 to 74 · 2021 to 2045 · every 2 years');
  assert.equal(row(1976, 'uk', 'bowel').chip, 'This year'); assert.equal(row(1977, 'uk', 'bowel').chip, 'Next year');
  assert.equal(row(1971, 'uk', 'cervical-last').chip, 'Ends in 9 years'); assert.equal(row(1965, 'uk', 'cervical-last', 2031).chip, 'Ended');
  assert.equal(row(1965, 'uk', 'bowel', 2041).chip, 'Past the age range');
});
test('bad input gives no card', () => {
  for (const [y, c] of [[1964, 'uk'], [1981, 'uk'], [1971, 'xx'], [1971.5, 'uk'], [NaN, 'uk'], [1971, 'constructor'], [1971, '__proto__']]) assert.equal(compute(table, y, c, 2026), null);
});
