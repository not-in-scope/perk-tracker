import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allStatuses, expiringSoon, feeCaptured, makeUsage, money, perkStatus,
} from '../site/lib/perks.js';
import { catalog, perk, use, vaultWith } from './fixtures.js';

const TODAY = '2026-12-09';

test('an unused credit has its full amount remaining', () => {
  const s = perkStatus(perk('lyft'), vaultWith(), TODAY);
  assert.equal(s.rolling, false);
  assert.equal(s.used, 0);
  assert.equal(s.remaining, 10);
  assert.equal(s.daysLeft, 22);
  assert.equal(s.period.key, '2026-12');
});

test('partial uses add up within the period', () => {
  const vault = vaultWith([
    use('dining', '2026-H2', 40, '2026-11-02'),
    use('dining', '2026-H2', 32.4, '2026-11-20'),
  ]);
  const s = perkStatus(perk('dining'), vault, TODAY);
  assert.equal(s.used, 72.4);
  assert.equal(s.remaining, 77.6);
  assert.equal(s.entries.length, 2);
});

test('usage from an earlier period does not count', () => {
  const vault = vaultWith([use('lyft', '2026-11', 10, '2026-11-03')]);
  assert.equal(perkStatus(perk('lyft'), vault, TODAY).remaining, 10);
});

test('remaining never goes below zero', () => {
  const vault = vaultWith([use('lyft', '2026-12', 25, '2026-12-03')]);
  assert.equal(perkStatus(perk('lyft'), vault, TODAY).remaining, 0);
});

test('a rolling credit is available until used, then returns after its interval', () => {
  assert.equal(perkStatus(perk('entry'), vaultWith(), TODAY).available, true);

  const vault = vaultWith([use('entry', null, 120, '2025-03-10')]);
  const s = perkStatus(perk('entry'), vault, TODAY);
  assert.equal(s.rolling, true);
  assert.equal(s.available, false);
  assert.equal(s.returns, '2029-03-10');

  assert.equal(perkStatus(perk('entry'), vault, '2029-03-10').available, true);
});

test('expiringSoon lists unused period credits ending within the window, soonest first', () => {
  const vault = vaultWith([use('lyft', '2026-12', 10, '2026-12-03')]);
  const soon = expiringSoon(allStatuses(catalog, vault, TODAY), 30);
  assert.deepEqual(soon.map((s) => s.perk.id), ['dining']);

  const all = expiringSoon(allStatuses(catalog, vaultWith(), TODAY), 30);
  assert.deepEqual(all.map((s) => s.perk.id), ['dining', 'lyft']);
});

test('feeCaptured sums usage dated inside the current card year', () => {
  const vault = vaultWith([
    use('travel', 'CY2025', 50, '2026-08-31'),
    use('travel', 'CY2026', 86.2, '2026-11-12'),
    use('lyft', '2026-12', 10, '2026-12-03'),
  ]);
  assert.deepEqual(feeCaptured(catalog, vault, TODAY), {
    captured: 96.2, fee: 795, yearStart: '2026-09-01', yearEnd: '2027-08-31',
  });
});

test('makeUsage stamps the current period key', () => {
  assert.deepEqual(makeUsage(perk('lyft'), 10, TODAY, '09-01', 'id1'), {
    id: 'id1', perkId: 'lyft', periodKey: '2026-12', amount: 10, date: TODAY,
  });
  assert.equal(makeUsage(perk('entry'), 120, TODAY, '09-01', 'id2').periodKey, null);
});

test('money formats whole and fractional dollars', () => {
  assert.equal(money(10), '$10');
  assert.equal(money(77.6), '$77.60');
});
