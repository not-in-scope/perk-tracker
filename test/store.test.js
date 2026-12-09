import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthError, createStore } from '../site/lib/store.js';
import { WrongPassphraseError } from '../site/lib/crypto.js';
import { addUsage } from '../site/lib/vault.js';

const PASS = 'orbit-walnut-canyon-fiddle';
const reply = (status, body = {}) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

function fakeGitHub({ repoExists = true, authStatus = null } = {}) {
  const gh = { file: null, sha: null, puts: 0 };
  gh.fetch = async (url, options = {}) => {
    if (authStatus) return reply(authStatus);
    if (url.endsWith('/repos/o/r')) return reply(repoExists ? 200 : 404);
    if (!repoExists) return reply(404);

    if ((options.method ?? 'GET') === 'GET') {
      return gh.file === null ? reply(404) : reply(200, { content: btoa(gh.file), sha: gh.sha });
    }

    const body = JSON.parse(options.body);
    if ((body.sha ?? null) !== gh.sha) return reply(409);
    gh.file = atob(body.content);
    gh.puts += 1;
    gh.sha = `sha${gh.puts}`;
    return reply(200, { content: { sha: gh.sha } });
  };
  return gh;
}

function storeOn(gh, passphrase = PASS) {
  return createStore({
    owner: 'o', repo: 'r', path: 'vault.json', token: 't', passphrase, fetchImpl: gh.fetch, iterations: 1000,
  });
}

const entry = (id) => ({ id, perkId: 'csr-lyft', periodKey: '2026-12', amount: 10, date: '2026-12-03' });

test('a missing vault file loads as an empty vault', async () => {
  const store = storeOn(fakeGitHub());
  const vault = await store.load();
  assert.deepEqual(vault.usage, []);
  assert.equal(store.vault, vault);
});

test('an update is saved encrypted and a second store can read it', async () => {
  const gh = fakeGitHub();
  const first = storeOn(gh);
  await first.load();
  await first.update((v) => addUsage(v, entry('a1')));

  assert.equal(gh.puts, 1);
  assert.equal(gh.file.includes('csr-lyft'), false);

  const second = storeOn(gh);
  assert.deepEqual((await second.load()).usage, [entry('a1')]);
});

test('a conflicting save reloads, reapplies the change, and keeps both edits', async () => {
  const gh = fakeGitHub();
  const phone = storeOn(gh);
  const laptop = storeOn(gh);
  await phone.load();
  await phone.update((v) => addUsage(v, entry('seed')));
  await laptop.load();

  await laptop.update((v) => addUsage(v, entry('from-laptop')));
  const merged = await phone.update((v) => addUsage(v, entry('from-phone')));

  assert.deepEqual(merged.usage.map((u) => u.id), ['seed', 'from-laptop', 'from-phone']);
});

test('a rejected token raises AuthError', async () => {
  await assert.rejects(() => storeOn(fakeGitHub({ authStatus: 401 })).load(), AuthError);
});

test('a token that cannot see the repo raises AuthError', async () => {
  await assert.rejects(() => storeOn(fakeGitHub({ repoExists: false })).load(), AuthError);
});

test('a wrong passphrase raises WrongPassphraseError', async () => {
  const gh = fakeGitHub();
  const store = storeOn(gh);
  await store.load();
  await store.update((v) => addUsage(v, entry('a1')));

  await assert.rejects(() => storeOn(gh, 'a-different-passphrase-entirely').load(), WrongPassphraseError);
});
