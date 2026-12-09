import test from 'node:test';
import assert from 'node:assert/strict';
import { activatedIds, addUsage, emptyVault, removeUsage, setActivated, updateSettings } from '../site/lib/vault.js';

const entry = { id: 'a1', perkId: 'lyft', periodKey: '2026-12', amount: 10, date: '2026-12-03' };

test('an empty vault has settings and no usage', () => {
  assert.deepEqual(emptyVault(), { version: 1, settings: { anniversary: '09-01' }, usage: [] });
});

test('addUsage returns a new vault and leaves the old one alone', () => {
  const before = emptyVault();
  const after = addUsage(before, entry);
  assert.deepEqual(after.usage, [entry]);
  assert.deepEqual(before.usage, []);
});

test('removeUsage drops the entry with that id and leaves the old vault alone', () => {
  const vault = addUsage(addUsage(emptyVault(), entry), { ...entry, id: 'a2' });
  const before = structuredClone(vault);
  assert.deepEqual(removeUsage(vault, 'a1').usage.map((u) => u.id), ['a2']);
  assert.deepEqual(vault, before);
});

test('updateSettings merges a patch', () => {
  assert.deepEqual(updateSettings(emptyVault(), { anniversary: '09-15' }).settings, { anniversary: '09-15' });
});

test('updateSettings keeps keys the patch does not name and leaves the old vault alone', () => {
  const vault = emptyVault();
  const before = structuredClone(vault);
  const once = updateSettings(vault, { timeZone: 'America/Los_Angeles' });
  const twice = updateSettings(once, { anniversary: '09-15' });
  assert.deepEqual(twice.settings, { anniversary: '09-15', timeZone: 'America/Los_Angeles' });
  assert.deepEqual(once.settings, { anniversary: '09-01', timeZone: 'America/Los_Angeles' });
  assert.deepEqual(vault, before);
});

test('setActivated adds and removes an id without repeats and leaves the old vault alone', () => {
  const before = emptyVault();
  assert.deepEqual(activatedIds(before), []);

  const once = setActivated(before, 'act-apple', true);
  const twice = setActivated(once, 'act-apple', true);
  assert.deepEqual(activatedIds(twice), ['act-apple']);
  assert.deepEqual(activatedIds(setActivated(twice, 'act-apple', false)), []);
  assert.deepEqual(before, emptyVault());
});
