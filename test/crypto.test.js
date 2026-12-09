import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CorruptVaultError, MIN_PASSPHRASE_LENGTH, WrongPassphraseError, newKey, openVault, passphraseOk, sealVault,
} from '../site/lib/crypto.js';

const PASS = 'orbit-walnut-canyon-fiddle';
const vault = { version: 1, settings: { anniversary: '09-01' }, usage: [{ id: 'a1', perkId: 'csr-lyft' }] };

const bytesOf = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const sealed = async () => JSON.parse(await sealVault(vault, await newKey(PASS, 1000)));
const openWith = (envelope, patch) => openVault(JSON.stringify({ ...envelope, ...patch }), PASS);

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

test('newKey refuses a passphrase that is too short', async () => {
  const tooShort = { name: 'Error', message: 'Passphrase is too short' };
  await assert.rejects(() => newKey('x'.repeat(19), 1000), tooShort);
  await assert.rejects(() => newKey(undefined, 1000), tooShort);
  await assert.doesNotReject(() => newKey('x'.repeat(20), 1000));
});

test('openVault does not enforce the passphrase length', async () => {
  const text = await sealVault(vault, await newKey(PASS, 1000));
  await assert.rejects(() => openVault(text, 'short'), WrongPassphraseError);
});

test('the salt is 16 bytes, the IV is 12 bytes, and the key is 256 bits', async () => {
  const keyInfo = await newKey(PASS, 1000);
  const envelope = JSON.parse(await sealVault(vault, keyInfo));
  assert.equal(bytesOf(envelope.salt).length, 16);
  assert.equal(bytesOf(envelope.iv).length, 12);
  assert.equal(keyInfo.key.algorithm.length, 256);
});

test('the key info from an opened vault seals a vault that opens again', async () => {
  const first = await openVault(await sealVault(vault, await newKey(PASS, 1000)), PASS);
  const changed = { ...first.vault, usage: [] };
  const second = await openVault(await sealVault(changed, first.keyInfo), PASS);
  assert.deepEqual(second.vault, changed);
  assert.equal(second.keyInfo.iterations, 1000);
  assert.deepEqual(second.keyInfo.salt, first.keyInfo.salt);
});

test('a passphrase opens the vault in either Unicode form', async () => {
  const text = await sealVault(vault, await newKey('café-walnut-canyon-fiddle', 1000));
  const opened = await openVault(text, 'café-walnut-canyon-fiddle');
  assert.deepEqual(opened.vault, vault);
});

test('an envelope that is not JSON is reported as damaged', async () => {
  await assert.rejects(() => openVault('not json', PASS), CorruptVaultError);
  await assert.rejects(() => openVault('null', PASS), CorruptVaultError);
  await assert.rejects(() => openVault('not json', PASS), {
    name: 'CorruptVaultError',
    message: 'The vault file is damaged or from a newer version',
  });
});

test('an unknown envelope version is reported as damaged', async () => {
  const envelope = await sealed();
  await assert.rejects(() => openWith(envelope, { v: 2 }), CorruptVaultError);
  await assert.rejects(() => openWith(envelope, { v: undefined }), CorruptVaultError);
});

test('an unknown key derivation is reported as damaged', async () => {
  await assert.rejects(async () => openWith(await sealed(), { kdf: 'scrypt' }), CorruptVaultError);
});

test('an iteration count that is not a positive integer is reported as damaged', async () => {
  const envelope = await sealed();
  for (const iter of [0, -1, 1.5, '1000', null]) {
    await assert.rejects(() => openWith(envelope, { iter }), CorruptVaultError, String(iter));
  }
});

test('a salt, IV, or ciphertext that is not base64 is reported as damaged', async () => {
  const envelope = await sealed();
  for (const field of ['salt', 'iv', 'ct']) {
    await assert.rejects(() => openWith(envelope, { [field]: '!!not base64!!' }), CorruptVaultError, field);
    await assert.rejects(() => openWith(envelope, { [field]: null }), CorruptVaultError, field);
  }
});

test('a truncated ciphertext fails authentication', async () => {
  const envelope = await sealed();
  const shorter = btoa(atob(envelope.ct).slice(0, -4));
  await assert.rejects(() => openWith(envelope, { ct: shorter }), WrongPassphraseError);
});
