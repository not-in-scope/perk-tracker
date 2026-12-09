import test from 'node:test';
import assert from 'node:assert/strict';
import { planNudges } from '../site/lib/nudges.js';
import { catalog, use, vaultWith } from './fixtures.js';

const LYFT_DEC = 'perk-tracker:lyft:2026-12-31:24th';

test('a plan has a create list and a keep list', () => {
  assert.deepEqual(Object.keys(planNudges(catalog, vaultWith(), '2026-12-17')).sort(), ['create', 'keep']);
});

test('an unused monthly credit gets a nudge on the 24th once it is inside the window', () => {
  assert.deepEqual(planNudges(catalog, vaultWith(), '2026-12-09').create.filter((n) => n.tag.includes(':lyft:')), []);

  const plan = planNudges(catalog, vaultWith(), '2026-12-17');
  assert.deepEqual(plan.create.find((n) => n.tag.includes(':lyft:')), {
    date: '2026-12-24',
    title: 'Use $10 Lyft credit by Dec 31',
    tag: LYFT_DEC,
  });
});

test('create covers today through today plus 8 days', () => {
  const created = (today) => planNudges(catalog, vaultWith(), today).create.some((n) => n.tag === LYFT_DEC);
  assert.equal(created('2026-12-15'), false);
  assert.equal(created('2026-12-16'), true);
  assert.equal(created('2026-12-24'), true);
  assert.equal(created('2026-12-25'), false);
});

test('keep covers today through today plus 40 days', () => {
  const kept = (today) => planNudges(catalog, vaultWith(), today).keep.includes('perk-tracker:dining:2026-12-31:30d');
  assert.equal(kept('2026-10-21'), false);
  assert.equal(kept('2026-10-22'), true);
  assert.equal(kept('2026-12-01'), true);
  assert.equal(kept('2026-12-02'), false);
});

test('a semiannual credit gets nudges 30 and 7 days before the period ends', () => {
  const early = planNudges(catalog, vaultWith(), '2026-12-01').create.filter((n) => n.tag.includes(':dining:'));
  assert.deepEqual(early.map((n) => [n.date, n.tag]), [['2026-12-01', 'perk-tracker:dining:2026-12-31:30d']]);

  const late = planNudges(catalog, vaultWith(), '2026-12-21').create.filter((n) => n.tag.includes(':dining:'));
  assert.deepEqual(late.map((n) => [n.date, n.tag]), [['2026-12-24', 'perk-tracker:dining:2026-12-31:7d']]);
});

test('a credit that ends inside its period is nudged against its end date', () => {
  const tickets = { id: 'tickets', name: 'Tickets credit', amount: 150, period: 'semiannual', anchor: 'calendar', ends: '2027-10-31' };
  const local = { ...catalog, perks: [tickets] };

  assert.deepEqual(planNudges(local, vaultWith(), '2027-09-25'), {
    create: [{ date: '2027-10-01', title: 'Use $150 Tickets credit by Oct 31', tag: 'perk-tracker:tickets:2027-10-31:30d' }],
    keep: ['perk-tracker:tickets:2027-10-31:30d', 'perk-tracker:tickets:2027-10-31:7d'],
  });
  assert.deepEqual(planNudges(local, vaultWith(), '2027-10-20'), {
    create: [{ date: '2027-10-24', title: 'Use $150 Tickets credit by Oct 31', tag: 'perk-tracker:tickets:2027-10-31:7d' }],
    keep: ['perk-tracker:tickets:2027-10-31:7d'],
  });
});

test('a card-year credit is tagged by its deadline, so a changed anniversary changes the tags', () => {
  const travel = (anniversary, today) => {
    const plan = planNudges(catalog, vaultWith([], { anniversary }), today);
    return {
      create: plan.create.filter((n) => n.tag.includes(':travel:')).map((n) => [n.date, n.tag]),
      keep: plan.keep.filter((tag) => tag.includes(':travel:')),
    };
  };

  assert.deepEqual(travel('09-01', '2027-08-01'), {
    create: [['2027-08-01', 'perk-tracker:travel:2027-08-31:30d']],
    keep: ['perk-tracker:travel:2027-08-31:30d', 'perk-tracker:travel:2027-08-31:7d'],
  });
  assert.deepEqual(travel('09-15', '2027-08-01'), {
    create: [],
    keep: ['perk-tracker:travel:2027-09-14:30d', 'perk-tracker:travel:2027-09-14:7d'],
  });
  assert.deepEqual(travel('09-15', '2027-08-10').create, [['2027-08-15', 'perk-tracker:travel:2027-09-14:30d']]);
  assert.deepEqual(travel('09-15', '2027-09-01').create, [['2027-09-07', 'perk-tracker:travel:2027-09-14:7d']]);
});

test('a partly used credit is nudged for the amount left', () => {
  const vault = vaultWith([use('dining', '2026-H2', 72.4, '2026-11-20')]);
  const nudge = planNudges(catalog, vault, '2026-12-21').create.find((n) => n.tag.includes(':dining:'));
  assert.equal(nudge.title, 'Use $77.60 Dining credit by Dec 31');
});

test('a fully used credit adds nothing to create or keep', () => {
  const unused = planNudges(catalog, vaultWith(), '2026-12-17');
  assert.equal(unused.create.some((n) => n.tag === LYFT_DEC), true);
  assert.equal(unused.keep.includes(LYFT_DEC), true);

  const vault = vaultWith([use('lyft', '2026-12', 10, '2026-12-03')]);
  assert.deepEqual(planNudges(catalog, vault, '2026-12-17'), {
    create: [{ date: '2026-12-24', title: 'Use $150 Dining credit by Dec 31', tag: 'perk-tracker:dining:2026-12-31:7d' }],
    keep: ['perk-tracker:dining:2026-12-31:7d'],
  });
});

test('rolling credits never get nudges', () => {
  const plan = planNudges(catalog, vaultWith(), '2026-12-17');
  assert.equal(plan.create.some((n) => n.tag.includes(':entry:')), false);
  assert.equal(plan.keep.some((tag) => tag.includes(':entry:')), false);
});

test('a credit that has ended gets no nudge', () => {
  const promo = { id: 'promo', name: 'Promo credit', amount: 25, period: 'monthly', anchor: 'calendar', ends: '2026-12-31' };
  const withPromo = { ...catalog, perks: [...catalog.perks, promo] };

  const before = planNudges(withPromo, vaultWith(), '2026-12-17');
  assert.equal(before.create.some((n) => n.tag === 'perk-tracker:promo:2026-12-31:24th'), true);
  assert.equal(before.keep.includes('perk-tracker:promo:2026-12-31:24th'), true);

  const after = planNudges(withPromo, vaultWith(), '2027-01-17');
  assert.equal(after.create.some((n) => n.tag === 'perk-tracker:lyft:2027-01-31:24th'), true);
  assert.equal(after.create.some((n) => n.tag.includes(':promo:')), false);
  assert.equal(after.keep.some((tag) => tag.includes(':promo:')), false);
});

test('nudges are sorted by date, then by tag', () => {
  const plan = planNudges(catalog, vaultWith(), '2026-12-01', 30);
  assert.deepEqual(plan.create.map((n) => [n.date, n.tag]), [
    ['2026-12-01', 'perk-tracker:dining:2026-12-31:30d'],
    ['2026-12-24', 'perk-tracker:dining:2026-12-31:7d'],
    ['2026-12-24', LYFT_DEC],
  ]);
  assert.deepEqual(plan.keep, [
    'perk-tracker:dining:2026-12-31:30d',
    'perk-tracker:dining:2026-12-31:7d',
    LYFT_DEC,
  ]);
});

test('every created tag is also kept, and keep is sorted without repeats', () => {
  const vaults = [vaultWith(), vaultWith([use('dining', '2026-H2', 72.4, '2026-11-20')]), vaultWith([], { anniversary: '01-05' })];
  const days = ['2026-11-25', '2026-12-01', '2026-12-16', '2026-12-17', '2026-12-24', '2026-12-28', '2027-01-18', '2027-08-01', '2027-08-24'];
  let created = 0;

  for (const vault of vaults) {
    for (const today of days) {
      const plan = planNudges(catalog, vault, today);
      for (const nudge of plan.create) assert.equal(plan.keep.includes(nudge.tag), true, `${today} ${nudge.tag}`);
      assert.deepEqual(plan.keep, [...new Set(plan.keep)].sort(), today);
      created += plan.create.length;
    }
  }
  assert.equal(created > 10, true);
});
