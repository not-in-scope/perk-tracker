import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CorruptVaultError, WrongPassphraseError } from '../site/lib/crypto.js';
import { AuthError } from '../site/lib/store.js';
import { errorMessage, readEnv, readVaultFile, runJob } from '../tools/job.js';
import { catalog, vaultWith } from './fixtures.js';

const MISSING = 'PERKS_PASSPHRASE and PERKS_DATA_TOKEN must both be set';

function runCli(env) {
  const clean = { ...process.env, ...env };
  for (const name of ['PERKS_PASSPHRASE', 'PERKS_DATA_TOKEN']) if (!(name in env)) delete clean[name];
  const script = fileURLToPath(new URL('../tools/job.js', import.meta.url));
  return spawnSync(process.execPath, [script, '--today=2026-12-21'], { env: clean, encoding: 'utf8' });
}

test('readEnv trims both values', () => {
  assert.deepEqual(
    readEnv({ PERKS_PASSPHRASE: '  orbit-walnut-canyon-fiddle\n', PERKS_DATA_TOKEN: '\tghp_abc \r\n' }),
    { passphrase: 'orbit-walnut-canyon-fiddle', token: 'ghp_abc' },
  );
});

test('readEnv refuses a missing or blank value', () => {
  const missing = { name: 'MissingEnvError', message: MISSING };
  assert.throws(() => readEnv({}), missing);
  assert.throws(() => readEnv({ PERKS_PASSPHRASE: 'orbit-walnut-canyon-fiddle' }), missing);
  assert.throws(() => readEnv({ PERKS_DATA_TOKEN: 'ghp_abc' }), missing);
  assert.throws(() => readEnv({ PERKS_PASSPHRASE: 'orbit-walnut-canyon-fiddle', PERKS_DATA_TOKEN: '  ' }), missing);
  assert.throws(() => readEnv({ PERKS_PASSPHRASE: ' \n', PERKS_DATA_TOKEN: 'ghp_abc' }), missing);
});

test('known failures print their own message', () => {
  let missing;
  try {
    readEnv({});
  } catch (err) {
    missing = err;
  }
  assert.equal(errorMessage(missing), MISSING);
  assert.equal(errorMessage(new AuthError()), 'GitHub rejected the token');
  assert.equal(errorMessage(new AuthError('The token cannot reach the data repo')), 'The token cannot reach the data repo');
  assert.equal(errorMessage(new WrongPassphraseError()), 'Wrong passphrase');
  assert.equal(errorMessage(new CorruptVaultError()), 'The vault file is damaged or from a newer version');
});

test('any other failure prints its name and none of its message', () => {
  const fakeToken = 'ghp_FAKEtoken0123456789';
  const leaky = new TypeError(`Bearer ${fakeToken} is an invalid header value.`);
  assert.equal(errorMessage(leaky), 'Unexpected failure (TypeError)');
  assert.equal(errorMessage(new Error(fakeToken)), 'Unexpected failure (Error)');

  const disguised = Object.assign(new Error(fakeToken), { name: 'AuthError' });
  const oddName = Object.assign(new Error('boom'), { name: fakeToken });
  const outputs = [leaky, new Error(fakeToken), disguised, oddName, fakeToken, { message: fakeToken }, null, undefined]
    .map(errorMessage);
  for (const output of outputs) {
    assert.match(output, /^Unexpected failure \(\w+\)$/);
    assert.equal(output.includes(fakeToken), false);
  }
});

test('the command prints a JSON error and exits with 1 when the environment is missing', () => {
  for (const env of [{}, { PERKS_PASSPHRASE: '   ', PERKS_DATA_TOKEN: ' ' }]) {
    const result = runCli(env);
    assert.equal(result.status, 1);
    assert.deepEqual(JSON.parse(result.stdout), { error: MISSING });
    assert.equal(result.stdout.trim().split('\n').length, 1);
  }
});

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

test('readEnv needs only the passphrase when the vault is a local file', () => {
  assert.deepEqual(readEnv({ PERKS_PASSPHRASE: ' orbit-walnut-canyon-fiddle ' }, { needToken: false }), {
    passphrase: 'orbit-walnut-canyon-fiddle',
  });
  assert.throws(() => readEnv({}, { needToken: false }), { name: 'MissingEnvError', message: 'PERKS_PASSPHRASE must be set' });
});

test('readVaultFile opens a sealed vault from disk', async () => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { newKey, sealVault } = await import('../site/lib/crypto.js');

  const passphrase = 'orbit-walnut-canyon-fiddle';
  const vault = { version: 1, settings: { anniversary: '09-14' }, usage: [] };
  const dir = await mkdtemp(join(tmpdir(), 'perk-job-'));
  const file = join(dir, 'vault.json');

  try {
    await writeFile(file, await sealVault(vault, await newKey(passphrase, 1000)));
    assert.deepEqual(await readVaultFile(file, passphrase), vault);
    await assert.rejects(readVaultFile(file, 'a-different-long-passphrase'), { name: 'WrongPassphraseError' });
    await assert.rejects(readVaultFile(join(dir, 'missing.json'), passphrase), { name: 'MissingVaultError' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
