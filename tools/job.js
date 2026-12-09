import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { DATA_REPO, TIME_ZONE } from '../site/lib/config.js';
import { buildDigest, digestDue } from '../site/lib/digest.js';
import { planNudges } from '../site/lib/nudges.js';
import { todayIso } from '../site/lib/periods.js';
import { CorruptVaultError, WrongPassphraseError, openVault } from '../site/lib/crypto.js';
import { AuthError, createStore } from '../site/lib/store.js';

class MissingEnvError extends Error {
  constructor(message = 'PERKS_PASSPHRASE and PERKS_DATA_TOKEN must both be set') {
    super(message);
    this.name = 'MissingEnvError';
  }
}

class MissingVaultError extends Error {
  constructor() {
    super('The vault file was not found. Save something on the page first.');
    this.name = 'MissingVaultError';
  }
}

const KNOWN_ERRORS = [MissingEnvError, MissingVaultError, AuthError, WrongPassphraseError, CorruptVaultError];

// The token is needed only when the vault is fetched from GitHub.
export function readEnv(env, { needToken = true } = {}) {
  const passphrase = (env.PERKS_PASSPHRASE ?? '').trim();
  const token = (env.PERKS_DATA_TOKEN ?? '').trim();

  if (!needToken) {
    if (!passphrase) throw new MissingEnvError('PERKS_PASSPHRASE must be set');
    return { passphrase };
  }

  if (!passphrase || !token) throw new MissingEnvError();
  return { passphrase, token };
}

// Reads the vault from a local clone of the data repo.
export async function readVaultFile(path, passphrase) {
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw new MissingVaultError();
  }
  return (await openVault(text, passphrase)).vault;
}

// Only known errors print their message. Any other message may echo the token.
export function errorMessage(err) {
  if (KNOWN_ERRORS.some((known) => err instanceof known)) return err.message;
  const name = err instanceof Error && /^[A-Za-z]{1,40}$/.test(err.name) ? err.name : 'Error';
  return `Unexpected failure (${name})`;
}

export function runJob(catalog, vault, today) {
  return {
    today,
    nudges: planNudges(catalog, vault, today),
    digest: digestDue(today) ? buildDigest(catalog, vault, today) : null,
  };
}

async function main() {
  const todayArg = process.argv.find((arg) => arg.startsWith('--today='));
  const today = todayArg ? todayArg.slice('--today='.length) : todayIso(TIME_ZONE);

  const fileArg = process.argv.find((arg) => arg.startsWith('--vault-file='));
  const vaultFile = fileArg ? fileArg.slice('--vault-file='.length) : null;

  const { passphrase, token } = readEnv(process.env, { needToken: !vaultFile });

  const catalog = JSON.parse(await readFile(new URL('../site/catalog.json', import.meta.url), 'utf8'));
  const vault = vaultFile
    ? await readVaultFile(vaultFile, passphrase)
    : await createStore({ ...DATA_REPO, token, passphrase }).load();

  console.log(JSON.stringify(runJob(catalog, vault, today), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.log(JSON.stringify({ error: errorMessage(err) }));
    process.exit(1);
  });
}
