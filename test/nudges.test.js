import test from 'node:test';
import assert from 'node:assert/strict';
import { planNudges } from '../site/lib/nudges.js';
import { catalog, use, vaultWith } from './fixtures.js';

test('an unused monthly credit gets a nudge on the 24th once it is inside the window', () => {
  assert.deepEqual(planNudges(catalog, vaultWith(), '2026-12-09').create.filter((n) => n.tag.includes(':lyft:')), []);

  const plan = planNudges(catalog, vaultWith(), '2026-12-17');
  assert.deepEqual(plan.create.find((n) => n.tag.includes(':lyft:')), {
    date: '2026-12-24',
    title: 'Use $10 Lyft credit by Dec 31',
    tag: 'perk-tracker:lyft:2026-12:24th',
  });
});

test('a semiannual credit gets nudges 30 and 7 days before the period ends', () => {
  const early = planNudges(catalog, vaultWith(), '2026-12-01').create.filter((n) => n.tag.includes(':dining:'));
  assert.deepEqual(early.map((n) => [n.date, n.tag]), [['2026-12-01', 'perk-tracker:dining:2026-H2:30d']]);

  const late = planNudges(catalog, vaultWith(), '2026-12-21').create.filter((n) => n.tag.includes(':dining:'));
  assert.deepEqual(late.map((n) => [n.date, n.tag]), [['2026-12-24', 'perk-tracker:dining:2026-H2:7d']]);
});

test('a partly used credit is nudged for the amount left', () => {
  const vault = vaultWith([use('dining', '2026-H2', 72.4, '2026-11-20')]);
  const nudge = planNudges(catalog, vault, '2026-12-21').create.find((n) => n.tag.includes(':dining:'));
  assert.equal(nudge.title, 'Use $77.60 Dining credit by Dec 31');
});

test('a fully used credit gets no nudge and its tag prefix is cleared', () => {
  const vault = vaultWith([use('lyft', '2026-12', 10, '2026-12-03')]);
  const plan = planNudges(catalog, vault, '2026-12-17');
  assert.equal(plan.create.some((n) => n.tag.includes(':lyft:')), false);
  assert.deepEqual(plan.clearPrefixes, ['perk-tracker:lyft:2026-12:']);
});

test('rolling credits never get nudges', () => {
  const plan = planNudges(catalog, vaultWith(), '2026-12-17');
  assert.equal(plan.create.some((n) => n.tag.includes(':entry:')), false);
  assert.equal(plan.clearPrefixes.some((p) => p.includes(':entry:')), false);
});

test('a credit that has ended gets no nudge', () => {
  const promo = { id: 'promo', name: 'Promo credit', amount: 25, period: 'monthly', anchor: 'calendar', ends: '2026-12-31' };
  const withPromo = { ...catalog, perks: [...catalog.perks, promo] };

  const before = planNudges(withPromo, vaultWith(), '2026-12-17');
  assert.equal(before.create.some((n) => n.tag === 'perk-tracker:promo:2026-12:24th'), true);

  const after = planNudges(withPromo, vaultWith(), '2027-01-17');
  assert.equal(after.create.some((n) => n.tag === 'perk-tracker:lyft:2027-01:24th'), true);
  assert.equal(after.create.some((n) => n.tag.includes(':promo:')), false);
  assert.equal(after.clearPrefixes.some((p) => p.includes(':promo:')), false);
});

test('nudges are sorted by date', () => {
  const dates = planNudges(catalog, vaultWith(), '2026-12-17', 14).create.map((n) => n.date);
  assert.deepEqual(dates, [...dates].sort());
});
