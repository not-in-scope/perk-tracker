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
