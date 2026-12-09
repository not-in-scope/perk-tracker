import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allStatuses, defaultUseAmount, expiringSoon, feeCaptured, makeUsage, money, perkStatus,
} from '../site/lib/perks.js';
import { catalog, perk, use, vaultWith } from './fixtures.js';

const TODAY = '2026-12-09';

const promo = { id: 'promo', name: 'Promo credit', amount: 25, period: 'monthly', anchor: 'calendar', ends: '2026-12-31' };
const withPromo = { ...catalog, perks: [...catalog.perks, promo] };

test('allStatuses keeps a credit through its end date and leaves it out afterwards', () => {
  const ids = (today) => allStatuses(withPromo, vaultWith(), today).map((s) => s.perk.id);
  assert.deepEqual(ids('2026-12-31'), ['lyft', 'dining', 'travel', 'entry', 'promo']);
  assert.deepEqual(ids('2027-01-01'), ['lyft', 'dining', 'travel', 'entry']);
});

test('a credit that ends inside its period has that end date as its deadline', () => {
  const tickets = { id: 'tickets', name: 'Tickets credit', amount: 150, period: 'semiannual', anchor: 'calendar', ends: '2027-10-31' };
  const vault = vaultWith([use('tickets', '2027-H2', 50, '2027-08-02')]);
  const s = perkStatus(tickets, vault, '2027-10-25');
  assert.deepEqual(s.period, { key: '2027-H2', start: '2027-07-01', end: '2027-10-31' });
  assert.equal(s.daysLeft, 6);
  assert.equal(s.remaining, 100);
});

test('an end date on or after the last day of the period leaves the period alone', () => {
  const later = { ...promo, ends: '2027-03-15' };
  assert.equal(perkStatus(promo, vaultWith(), TODAY).period.end, '2026-12-31');
  assert.equal(perkStatus(later, vaultWith(), TODAY).period.end, '2026-12-31');
  assert.equal(perkStatus(later, vaultWith(), TODAY).daysLeft, 22);
});

test('feeCaptured still counts card-year usage of a credit that has ended', () => {
  const vault = vaultWith([use('promo', '2026-12', 25, '2026-12-03')]);
  assert.equal(allStatuses(withPromo, vault, '2027-01-21').some((s) => s.perk.id === 'promo'), false);
  assert.equal(feeCaptured(withPromo, vault, '2027-01-21').captured, 25);
});

test('defaultUseAmount is the full amount for a rolling credit', () => {
  assert.equal(defaultUseAmount(perkStatus(perk('entry'), vaultWith(), TODAY)), 120);
});

test('defaultUseAmount is what remains, capped by the per-use limit', () => {
  const hotel = { id: 'hotel', name: 'Hotel credit', amount: 500, period: 'annual', anchor: 'calendar', maxPerUse: 250 };
  const amountAfter = (used) => {
    const usage = used > 0 ? [use('hotel', '2026', used, '2026-03-01')] : [];
    return defaultUseAmount(perkStatus(hotel, vaultWith(usage), TODAY));
  };
  assert.equal(amountAfter(0), 250);
  assert.equal(amountAfter(250), 250);
  assert.equal(amountAfter(400), 100);

  const dining = vaultWith([use('dining', '2026-H2', 72.4, '2026-11-20')]);
  assert.equal(defaultUseAmount(perkStatus(perk('dining'), dining, TODAY)), 77.6);
});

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

test('expiringSoon orders by days left before name', () => {
  const local = {
    fee: 795,
    perks: [
      { id: 'apple', name: 'Apple credit', amount: 10, period: 'monthly', anchor: 'calendar' },
      { id: 'zebra', name: 'Zebra credit', amount: 300, period: 'annual', anchor: 'anniversary' },
    ],
  };
  const statuses = allStatuses(local, vaultWith([], { anniversary: '12-20' }), TODAY);
  const soon = expiringSoon(statuses, 30);
  assert.deepEqual(soon.map((s) => [s.perk.id, s.daysLeft]), [['zebra', 10], ['apple', 22]]);
});

test('expiringSoon includes a credit exactly at the window edge and excludes one a day beyond', () => {
  const local = {
    fee: 795,
    perks: [
      { id: 'edge', name: 'Edge credit', amount: 10, period: 'monthly', anchor: 'calendar' },
      { id: 'beyond', name: 'Beyond credit', amount: 300, period: 'annual', anchor: 'anniversary' },
    ],
  };
  const statuses = allStatuses(local, vaultWith([], { anniversary: '01-02' }), '2026-12-01');
  assert.deepEqual(statuses.map((s) => s.daysLeft), [30, 31]);
  assert.deepEqual(expiringSoon(statuses, 30).map((s) => s.perk.id), ['edge']);
});

test('an anniversary credit matches usage by date, so a corrected anniversary reassigns it', () => {
  const usage = [{ id: 'u1', perkId: 'travel', periodKey: 'CY2026', amount: 300, date: '2026-11-12' }];

  const december = vaultWith(usage, { anniversary: '12-01' });
  assert.equal(perkStatus(perk('travel'), december, TODAY).remaining, 300);
  assert.equal(feeCaptured(catalog, december, TODAY).captured, 0);

  const september = vaultWith(usage, { anniversary: '09-01' });
  assert.equal(perkStatus(perk('travel'), september, TODAY).remaining, 0);
  assert.equal(feeCaptured(catalog, september, TODAY).captured, 300);
});

test('a calendar credit still matches usage by period key', () => {
  const vault = vaultWith([use('lyft', '2026-11', 10, '2026-12-03')]);
  assert.equal(perkStatus(perk('lyft'), vault, TODAY).remaining, 10);
});

test('feeCaptured includes the first and last day of the card year and excludes the day before', () => {
  const vault = vaultWith([
    use('travel', 'CY2025', 1, '2026-08-31'),
    use('travel', 'CY2026', 20, '2026-09-01'),
    use('travel', 'CY2026', 300, '2027-08-31'),
  ]);
  assert.equal(feeCaptured(catalog, vault, TODAY).captured, 320);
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

test('makeUsage stores the amount as a number', () => {
  const entry = makeUsage(perk('lyft'), '4', TODAY, '09-01', 'id1');
  assert.equal(entry.amount, 4);
  assert.equal(typeof entry.amount, 'number');
});

test('makeUsage refuses an amount that is not a positive number', () => {
  for (const bad of [0, -1, 'abc']) {
    assert.throws(
      () => makeUsage(perk('lyft'), bad, TODAY, '09-01', 'id1'),
      { name: 'Error', message: 'Amount must be a positive number' },
      String(bad),
    );
  }
});

test('money formats whole and fractional dollars', () => {
  assert.equal(money(10), '$10');
  assert.equal(money(77.6), '$77.60');
});
