import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDigest, digestDue } from '../site/lib/digest.js';
import { catalog, use, vaultWith } from './fixtures.js';

test('the digest is due from the 20th through the 26th', () => {
  assert.equal(digestDue('2026-12-19'), false);
  assert.equal(digestDue('2026-12-20'), true);
  assert.equal(digestDue('2026-12-26'), true);
  assert.equal(digestDue('2026-12-27'), false);
});

test('the digest lists unused credits, rolling credits, and the card year total', () => {
  const vault = vaultWith([
    use('lyft', '2026-12', 10, '2026-12-03'),
    use('dining', '2026-H2', 72.4, '2026-11-20'),
    use('travel', 'CY2026', 86.2, '2026-11-12'),
  ]);

  assert.deepEqual(buildDigest(catalog, vault, '2026-12-21'), {
    subject: 'Perk tracker: 2 unused credits',
    body: [
      'Unused credits as of Dec 21',
      '',
      '- Dining credit: $77.60 left, use by Dec 31 (10 days)',
      '- Travel credit: $213.80 left, use by Aug 31 (253 days)',
      '',
      'Available when needed',
      '- Global Entry credit: $120',
      '',
      'Used this card year: $168.60. Annual fee: $795.',
    ].join('\n'),
  });
});

test('the digest leaves out a credit that has ended', () => {
  const promo = { id: 'promo', name: 'Promo credit', amount: 25, period: 'monthly', anchor: 'calendar', ends: '2026-12-31' };
  const withPromo = { ...catalog, perks: [...catalog.perks, promo] };

  const before = buildDigest(withPromo, vaultWith(), '2026-12-21');
  assert.equal(before.body.includes('- Promo credit: $25 left, use by Dec 31 (10 days)'), true);
  assert.equal(before.subject, 'Perk tracker: 4 unused credits');

  const after = buildDigest(withPromo, vaultWith(), '2027-01-21');
  assert.equal(after.body.includes('Promo credit'), false);
  assert.equal(after.subject, 'Perk tracker: 3 unused credits');
});

test('the digest counts one day in the singular', () => {
  const lyftLine = (today) => buildDigest(catalog, vaultWith(), today).body.split('\n').find((line) => line.includes('Lyft'));
  assert.equal(lyftLine('2026-12-29'), '- Lyft credit: $10 left, use by Dec 31 (2 days)');
  assert.equal(lyftLine('2026-12-30'), '- Lyft credit: $10 left, use by Dec 31 (1 day)');
  assert.equal(lyftLine('2026-12-31'), '- Lyft credit: $10 left, use by Dec 31 (0 days)');
});

test('the digest gives the end date of a credit that ends inside its period', () => {
  const tickets = { id: 'tickets', name: 'Tickets credit', amount: 150, period: 'semiannual', anchor: 'calendar', ends: '2027-10-31' };
  const digest = buildDigest({ ...catalog, perks: [tickets] }, vaultWith(), '2027-10-25');
  assert.equal(digest.body.includes('- Tickets credit: $150 left, use by Oct 31 (6 days)'), true);
});

test('the digest says so when nothing is unused', () => {
  const vault = vaultWith([
    use('lyft', '2026-12', 10, '2026-12-03'),
    use('dining', '2026-H2', 150, '2026-11-20'),
    use('travel', 'CY2026', 300, '2026-11-12'),
    use('entry', null, 120, '2026-10-01'),
  ]);
  const digest = buildDigest(catalog, vault, '2026-12-21');
  assert.equal(digest.subject, 'Perk tracker: 0 unused credits');
  assert.equal(digest.body.includes('Every credit in its current period is used.'), true);
  assert.equal(digest.body.includes('Available when needed'), false);
});
