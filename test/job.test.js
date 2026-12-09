import test from 'node:test';
import assert from 'node:assert/strict';
import { runJob } from '../tools/job.js';
import { catalog, vaultWith } from './fixtures.js';

test('the job reports nudges and leaves the digest out before the 20th', () => {
  const out = runJob(catalog, vaultWith(), '2026-12-17');
  assert.equal(out.today, '2026-12-17');
  assert.equal(out.nudges.create.some((n) => n.tag === 'perk-tracker:lyft:2026-12:24th'), true);
  assert.deepEqual(out.nudges.clearPrefixes, []);
  assert.equal(out.digest, null);
});

test('the job includes the digest from the 20th through the 26th', () => {
  const out = runJob(catalog, vaultWith(), '2026-12-21');
  assert.equal(out.digest.subject, 'Perk tracker: 3 unused credits');
});
