import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { DATA_REPO, TIME_ZONE } from '../site/lib/config.js';
import { buildDigest, digestDue } from '../site/lib/digest.js';
import { planNudges } from '../site/lib/nudges.js';
import { todayIso } from '../site/lib/periods.js';
import { CorruptVaultError, WrongPassphraseError } from '../site/lib/crypto.js';
import { AuthError, createStore } from '../site/lib/store.js';

class MissingEnvError extends Error {
  constructor() {
    super('PERKS_PASSPHRASE and PERKS_DATA_TOKEN must both be set');
    this.name = 'MissingEnvError';
  }
}

const KNOWN_ERRORS = [MissingEnvError, AuthError, WrongPassphraseError, CorruptVaultError];

export function readEnv(env) {
  const passphrase = (env.PERKS_PASSPHRASE ?? '').trim();
  const token = (env.PERKS_DATA_TOKEN ?? '').trim();
  if (!passphrase || !token) throw new MissingEnvError();
  return { passphrase, token };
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

  const { passphrase, token } = readEnv(process.env);

  const catalog = JSON.parse(await readFile(new URL('../site/catalog.json', import.meta.url), 'utf8'));
  const vault = await createStore({ ...DATA_REPO, token, passphrase }).load();

  console.log(JSON.stringify(runJob(catalog, vault, today), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.log(JSON.stringify({ error: errorMessage(err) }));
    process.exit(1);
  });
}
