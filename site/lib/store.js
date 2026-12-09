import { CorruptVaultError, newKey, openVault, sealVault } from './crypto.js';
import { emptyVault } from './vault.js';

export class AuthError extends Error {
  constructor(message = 'GitHub rejected the token') {
    super(message);
    this.name = 'AuthError';
  }
}

class ConflictError extends Error {}

const isPlainObject = (value) => value !== null
  && typeof value === 'object'
  && Object.getPrototypeOf(value) === Object.prototype;

const isVault = (value) => isPlainObject(value) && Array.isArray(value.usage) && isPlainObject(value.settings);

export function createStore({ owner, repo, path, token, passphrase, fetchImpl = fetch, iterations }) {
  const repoUrl = `https://api.github.com/repos/${owner}/${repo}`;
  const fileUrl = `${repoUrl}/contents/${path}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  // { vault, sha, keyInfo } after the first load
  let state = null;

  // Settles when the latest update has settled. It never rejects.
  let queue = Promise.resolve();

  async function load() {
    const res = await fetchImpl(fileUrl, { headers, cache: 'no-store' });
    if (res.status === 401 || res.status === 403) throw new AuthError();

    if (res.status === 404) {
      // GitHub answers 404 for a missing file and for a repo the token cannot see.
      const repoRes = await fetchImpl(repoUrl, { headers, cache: 'no-store' });
      if (!repoRes.ok) throw new AuthError('The token cannot reach the data repo');
      state = { vault: emptyVault(), sha: null, keyInfo: await newKey(passphrase, iterations) };
      return state.vault;
    }

    if (!res.ok) throw new Error(`GitHub read failed with status ${res.status}`);

    const body = await res.json();

    // A directory at the path answers with a list and no content.
    if (typeof body?.content !== 'string') throw new CorruptVaultError();

    const { vault, keyInfo } = await openVault(atob(body.content.replace(/\s/g, '')), passphrase);
    state = { vault, sha: body.sha, keyInfo };
    return vault;
  }

  async function write(vault) {
    if (!isVault(vault)) throw new Error('Refusing to save an invalid vault');

    const body = { message: 'Update vault', content: btoa(await sealVault(vault, state.keyInfo)) };
    if (state.sha) body.sha = state.sha;

    const res = await fetchImpl(fileUrl, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (res.status === 401 || res.status === 403 || res.status === 404) throw new AuthError();
    if (res.status === 409 || res.status === 422) throw new ConflictError();
    if (!res.ok) throw new Error(`GitHub write failed with status ${res.status}`);

    const saved = await res.json();
    state = { ...state, vault, sha: saved.content.sha };
  }

  async function apply(mutate) {
    if (!state) await load();
    try {
      await write(mutate(state.vault));
    } catch (err) {
      if (!(err instanceof ConflictError)) throw err;
      await load();
      try {
        await write(mutate(state.vault));
      } catch (retryErr) {
        if (retryErr instanceof ConflictError) throw new Error('The vault kept changing. Try again.');
        throw retryErr;
      }
    }
    return state.vault;
  }

  // mutate is a synchronous pure function from vault to vault. It may run twice.
  // Updates run one at a time, each on the vault the previous one left.
  function update(mutate) {
    const run = queue.then(() => apply(mutate));
    queue = run.catch(() => {});
    return run;
  }

  return {
    load,
    update,
    get vault() {
      return state ? state.vault : null;
    },
  };
}
