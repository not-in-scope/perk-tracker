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

test('optional end dates and per-use caps are well formed', () => {
  for (const p of catalog.perks) {
    if ('ends' in p) assert.match(p.ends, /^\d{4}-\d{2}-\d{2}$/, p.id);
    if ('maxPerUse' in p) {
      assert.equal(typeof p.maxPerUse, 'number', p.id);
      assert.equal(p.maxPerUse > 0 && p.maxPerUse <= p.amount, true, p.id);
    }
  }
});

test('the catalog carries the known end dates and the per-stay cap', () => {
  const byId = Object.fromEntries(catalog.perks.map((p) => [p.id, p]));
  const ends = Object.fromEntries(catalog.perks.filter((p) => 'ends' in p).map((p) => [p.id, p.ends]));
  assert.deepEqual(ends, {
    'csr-lyft': '2027-09-30',
    'csr-doordash': '2029-12-31',
    'csr-doordash-other': '2029-12-31',
    'csr-peloton': '2027-12-31',
    'csr-stubhub': '2027-12-31',
    'csr-select-hotels': '2026-12-31',
  });
  assert.equal(byId['csr-edit'].maxPerUse, 250);
  assert.equal(byId['csr-edit'].name, 'The Edit hotel credit');
  assert.equal('csr-doordash-restaurant' in byId, false);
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
