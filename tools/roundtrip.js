import assert from 'node:assert/strict';
import { createStore } from '../site/lib/store.js';
import { addUsage } from '../site/lib/vault.js';
import { DATA_REPO } from '../site/lib/config.js';

const token = process.env.GH_TOKEN;
if (!token) throw new Error('Set GH_TOKEN, for example GH_TOKEN=$(gh auth token)');

const target = { ...DATA_REPO, path: 'vault-test.json' };
const passphrase = 'roundtrip-check-not-a-real-passphrase';
const entry = { id: 'rt1', perkId: 'csr-lyft', periodKey: '2026-12', amount: 10, date: '2026-12-03' };

const first = createStore({ ...target, token, passphrase });
assert.deepEqual((await first.load()).usage, []);
await first.update((v) => addUsage(v, entry));

const second = createStore({ ...target, token, passphrase });
assert.deepEqual((await second.load()).usage, [entry]);

const url = `https://api.github.com/repos/${target.owner}/${target.repo}/contents/${target.path}`;
const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' };
const { sha } = await (await fetch(url, { headers })).json();
const del = await fetch(url, {
  method: 'DELETE',
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify({ message: 'Remove round-trip test file', sha }),
});
assert.equal(del.ok, true);

console.log('Round trip passed');
