import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, addYears, currentPeriod, daysBetween, parseDate, prettyDate, todayIso, toIso,
} from '../site/lib/periods.js';

const monthly = { period: 'monthly', anchor: 'calendar' };
const semiannual = { period: 'semiannual', anchor: 'calendar' };
const annual = { period: 'annual', anchor: 'calendar' };
const cardYear = { period: 'annual', anchor: 'anniversary' };

test('monthly period covers the calendar month', () => {
  assert.deepEqual(currentPeriod(monthly, '2026-12-09'), {
    key: '2026-12', start: '2026-12-01', end: '2026-12-31',
  });
  assert.equal(currentPeriod(monthly, '2028-02-10').end, '2028-02-29');
});

test('semiannual period splits at July 1', () => {
  assert.deepEqual(currentPeriod(semiannual, '2026-06-30'), {
    key: '2026-H1', start: '2026-01-01', end: '2026-06-30',
  });
  assert.deepEqual(currentPeriod(semiannual, '2026-07-01'), {
    key: '2026-H2', start: '2026-07-01', end: '2026-12-31',
  });
});

test('annual calendar period covers the calendar year', () => {
  assert.deepEqual(currentPeriod(annual, '2026-12-09'), {
    key: '2026', start: '2026-01-01', end: '2026-12-31',
  });
});

test('card year starts on the anniversary', () => {
  assert.deepEqual(currentPeriod(cardYear, '2026-12-09', '09-15'), {
    key: 'CY2026', start: '2026-09-15', end: '2027-09-14',
  });
  assert.equal(currentPeriod(cardYear, '2026-09-14', '09-15').key, 'CY2025');
  assert.equal(currentPeriod(cardYear, '2026-09-15', '09-15').key, 'CY2026');
});

test('a Feb 29 anniversary falls on Feb 28 in years without a leap day', () => {
  assert.deepEqual(currentPeriod(cardYear, '2027-03-01', '02-29'), {
    key: 'CY2027', start: '2027-02-28', end: '2028-02-28',
  });
  assert.deepEqual(currentPeriod(cardYear, '2028-03-01', '02-29'), {
    key: 'CY2028', start: '2028-02-29', end: '2029-02-27',
  });
  assert.equal(currentPeriod(cardYear, '2027-02-28', '02-29').start, '2027-02-28');
  assert.equal(currentPeriod(cardYear, '2028-02-28', '02-29').start, '2027-02-28');
});

test('a rolling credit has no period', () => {
  assert.equal(currentPeriod({ period: 'rolling' }, '2026-12-09'), null);
});

test('an unknown period throws', () => {
  assert.throws(() => currentPeriod({ period: 'weekly' }, '2026-12-09'), /Unknown period/);
});

test('date helpers', () => {
  assert.deepEqual(parseDate('2026-12-09'), { y: 2026, m: 12, d: 9 });
  assert.equal(toIso(2026, 3, 5), '2026-03-05');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-12-31', -30), '2026-12-01');
  assert.equal(daysBetween('2026-12-09', '2026-12-31'), 22);
  assert.equal(addYears('2025-03-10', 4), '2029-03-10');
  assert.equal(addYears('2024-02-29', 1), '2025-02-28');
  assert.equal(prettyDate('2026-12-31'), 'Dec 31');
});

test('todayIso uses the given time zone', () => {
  const now = new Date('2026-12-10T05:00:00Z');
  assert.equal(todayIso('America/Los_Angeles', now), '2026-12-09');
  assert.equal(todayIso('UTC', now), '2026-12-10');
});
