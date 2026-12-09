import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_PASSPHRASE_LENGTH, WrongPassphraseError, newKey, openVault, passphraseOk, sealVault,
} from '../site/lib/crypto.js';

const PASS = 'orbit-walnut-canyon-fiddle';
const vault = { version: 1, settings: { anniversary: '09-01' }, usage: [{ id: 'a1', perkId: 'csr-lyft' }] };

test('a sealed vault opens with the same passphrase', async () => {
  const keyInfo = await newKey(PASS, 1000);
  const text = await sealVault(vault, keyInfo);
  const opened = await openVault(text, PASS);
  assert.deepEqual(opened.vault, vault);
  assert.equal(opened.keyInfo.iterations, 1000);
});

test('the sealed text does not contain the plaintext', async () => {
  const text = await sealVault(vault, await newKey(PASS, 1000));
  assert.equal(text.includes('csr-lyft'), false);
  const envelope = JSON.parse(text);
  assert.deepEqual(Object.keys(envelope).sort(), ['ct', 'iter', 'iv', 'kdf', 'salt', 'v']);
  assert.equal(envelope.kdf, 'PBKDF2-SHA256');
});

test('a wrong passphrase is rejected', async () => {
  const text = await sealVault(vault, await newKey(PASS, 1000));
  await assert.rejects(() => openVault(text, 'not-the-right-passphrase'), WrongPassphraseError);
});

test('each seal uses a fresh IV and keeps the salt', async () => {
  const keyInfo = await newKey(PASS, 1000);
  const a = JSON.parse(await sealVault(vault, keyInfo));
  const b = JSON.parse(await sealVault(vault, keyInfo));
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.ct, b.ct);
  assert.equal(a.salt, b.salt);
});

test('new keys default to 600,000 iterations', async () => {
  const keyInfo = await newKey(PASS);
  assert.equal(keyInfo.iterations, 600000);
});

test('passphrases shorter than the minimum are refused', () => {
  assert.equal(MIN_PASSPHRASE_LENGTH, 20);
  assert.equal(passphraseOk('short'), false);
  assert.equal(passphraseOk('x'.repeat(20)), true);
});
