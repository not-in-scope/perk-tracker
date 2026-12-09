import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { currentPeriod } from '../site/lib/periods.js';

const catalog = JSON.parse(await readFile(new URL('../site/catalog.json', import.meta.url), 'utf8'));

test('the catalog names the card and its fee', () => {
  assert.equal(typeof catalog.card, 'string');
  assert.equal(catalog.fee > 0, true);
});

test('every perk has a unique id, a name, and a positive amount', () => {
  const ids = catalog.perks.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const p of catalog.perks) {
    assert.match(p.id, /^[a-z0-9-]+$/);
    assert.equal(typeof p.name, 'string');
    assert.equal(p.amount > 0, true);
  }
});

test('every perk has a period the code understands', () => {
  for (const p of catalog.perks) {
    if (p.period === 'rolling') {
      assert.equal(Number.isInteger(p.rollingYears) && p.rollingYears > 0, true, p.id);
    } else {
      assert.doesNotThrow(() => currentPeriod(p, '2026-12-09', '09-01'), p.id);
    }
    assert.equal(['calendar', 'anniversary'].includes(p.anchor), true, p.id);
    if (p.anchor === 'anniversary') assert.equal(p.period, 'annual', p.id);
  }
});
