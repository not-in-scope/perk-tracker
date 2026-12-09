import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { DATA_REPO, TIME_ZONE } from '../site/lib/config.js';
import { buildDigest, digestDue } from '../site/lib/digest.js';
import { planNudges } from '../site/lib/nudges.js';
import { todayIso } from '../site/lib/periods.js';
import { createStore } from '../site/lib/store.js';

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

  const passphrase = process.env.PERKS_PASSPHRASE;
  const token = process.env.PERKS_DATA_TOKEN;
  if (!passphrase || !token) throw new Error('PERKS_PASSPHRASE and PERKS_DATA_TOKEN must both be set');

  const catalog = JSON.parse(await readFile(new URL('../site/catalog.json', import.meta.url), 'utf8'));
  const vault = await createStore({ ...DATA_REPO, token, passphrase }).load();

  console.log(JSON.stringify(runJob(catalog, vault, today), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.log(JSON.stringify({ error: err.message }));
    process.exit(1);
  });
}
