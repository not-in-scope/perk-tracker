import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthError, createStore } from '../site/lib/store.js';
import { CorruptVaultError, WrongPassphraseError } from '../site/lib/crypto.js';
import { addUsage } from '../site/lib/vault.js';

const PASS = 'orbit-walnut-canyon-fiddle';
const reply = (status, body = {}) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

// gh.conflicts makes that many PUTs answer 409. getBody replaces the body of a file read.
function fakeGitHub({ repoExists = true, authStatus = null, getBody = null } = {}) {
  const gh = { file: null, sha: null, puts: 0, conflicts: 0 };
  gh.fetch = async (url, options = {}) => {
    if (authStatus) return reply(authStatus);
    if (url.endsWith('/repos/o/r')) return reply(repoExists ? 200 : 404);
    if (!repoExists) return reply(404);

    if ((options.method ?? 'GET') === 'GET') {
      if (getBody) return reply(200, getBody);
      return gh.file === null ? reply(404) : reply(200, { content: btoa(gh.file), sha: gh.sha });
    }

    const body = JSON.parse(options.body);
    if (gh.conflicts > 0) {
      gh.conflicts -= 1;
      return reply(409);
    }
    if (body.sha === undefined && gh.file !== null) return reply(422);
    if (body.sha !== undefined && body.sha !== gh.sha) return reply(409);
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

test('two stores that both create the file keep both edits', async () => {
  const gh = fakeGitHub();
  const phone = storeOn(gh);
  const laptop = storeOn(gh);
  await phone.load();
  await laptop.load();

  await laptop.update((v) => addUsage(v, entry('from-laptop')));
  const merged = await phone.update((v) => addUsage(v, entry('from-phone')));

  assert.deepEqual(merged.usage.map((u) => u.id), ['from-laptop', 'from-phone']);
});

test('overlapping updates on one store run in order and keep both edits', async () => {
  const gh = fakeGitHub();
  const store = storeOn(gh);
  await store.load();

  const seenBySecond = [];
  const first = store.update((v) => addUsage(v, entry('A')));
  const second = store.update((v) => {
    seenBySecond.push(v.usage.map((u) => u.id));
    return addUsage(v, entry('B'));
  });
  await Promise.all([first, second]);

  assert.deepEqual(seenBySecond, [['A']]);
  assert.deepEqual((await storeOn(gh).load()).usage.map((u) => u.id), ['A', 'B']);
});

test('a second conflict in a row gives up and leaves the store usable', async () => {
  const gh = fakeGitHub();
  const store = storeOn(gh);
  await store.load();
  await store.update((v) => addUsage(v, entry('seed')));

  let runs = 0;
  gh.conflicts = 2;
  await assert.rejects(
    () => store.update((v) => {
      runs += 1;
      return addUsage(v, entry('lost'));
    }),
    { name: 'Error', message: 'The vault kept changing. Try again.' },
  );
  assert.equal(runs, 2);
  assert.equal(gh.puts, 1);

  const after = await store.update((v) => addUsage(v, entry('later')));
  assert.deepEqual(after.usage.map((u) => u.id), ['seed', 'later']);
  assert.deepEqual((await storeOn(gh).load()).usage.map((u) => u.id), ['seed', 'later']);
});

test('a mutate that throws propagates, writes nothing, and does not block later updates', async () => {
  const gh = fakeGitHub();
  const store = storeOn(gh);
  const before = await store.load();

  const failing = store.update(() => {
    throw new Error('bad edit');
  });
  const later = store.update((v) => addUsage(v, entry('B')));

  await assert.rejects(failing, { name: 'Error', message: 'bad edit' });
  assert.deepEqual(before.usage, []);
  assert.deepEqual((await later).usage.map((u) => u.id), ['B']);
  assert.equal(gh.puts, 1);
});

test('a mutate that does not return a vault is refused and nothing is written', async () => {
  const gh = fakeGitHub();
  const store = storeOn(gh);
  const before = await store.load();
  const refused = { name: 'Error', message: 'Refusing to save an invalid vault' };

  const bad = [
    () => undefined,
    async (v) => addUsage(v, entry('async')),
    () => null,
    () => [],
    (v) => ({ ...v, usage: 'none' }),
    (v) => ({ ...v, settings: null }),
  ];
  for (const mutate of bad) {
    await assert.rejects(() => store.update(mutate), refused, String(mutate));
    assert.equal(gh.puts, 0);
    assert.equal(gh.file, null);
    assert.equal(store.vault, before);
  }
});

test('a file read without text content is reported as damaged', async () => {
  const directory = [{ name: 'vault.json', type: 'file' }];
  await assert.rejects(() => storeOn(fakeGitHub({ getBody: directory })).load(), CorruptVaultError);
  await assert.rejects(() => storeOn(fakeGitHub({ getBody: { sha: 'abc' } })).load(), CorruptVaultError);
});

test('a rejected token raises AuthError', async () => {
  await assert.rejects(() => storeOn(fakeGitHub({ authStatus: 401 })).load(), AuthError);
});

test('a forbidden token raises AuthError', async () => {
  await assert.rejects(() => storeOn(fakeGitHub({ authStatus: 403 })).load(), AuthError);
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
