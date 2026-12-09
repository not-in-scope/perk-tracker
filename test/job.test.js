import test from 'node:test';
import assert from 'node:assert/strict';
import { runJob } from '../tools/job.js';
import { catalog, vaultWith } from './fixtures.js';

test('the job reports nudges and leaves the digest out before the 20th', () => {
  const out = runJob(catalog, vaultWith(), '2026-12-17');
  assert.equal(out.today, '2026-12-17');
  assert.deepEqual(Object.keys(out.nudges), ['create', 'keep']);
  assert.deepEqual(out.nudges.create.map((n) => n.tag), [
    'perk-tracker:dining:2026-12-31:7d',
    'perk-tracker:lyft:2026-12-31:24th',
  ]);
  assert.deepEqual(out.nudges.keep, [
    'perk-tracker:dining:2026-12-31:7d',
    'perk-tracker:lyft:2026-12-31:24th',
  ]);
  assert.equal(out.digest, null);
});

test('the job includes the digest from the 20th through the 26th', () => {
  const out = runJob(catalog, vaultWith(), '2026-12-21');
  assert.equal(out.digest.subject, 'Perk tracker: 3 unused credits');
});
