import { newKey, openVault, sealVault } from './crypto.js';
import { emptyVault } from './vault.js';

export class AuthError extends Error {
  constructor(message = 'GitHub rejected the token') {
    super(message);
    this.name = 'AuthError';
  }
}

class ConflictError extends Error {}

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
    const { vault, keyInfo } = await openVault(atob(body.content.replace(/\s/g, '')), passphrase);
    state = { vault, sha: body.sha, keyInfo };
    return vault;
  }

  async function write(vault) {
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

  // mutate is a pure function from vault to vault. It may run twice.
  async function update(mutate) {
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

  return {
    load,
    update,
    get vault() {
      return state ? state.vault : null;
    },
  };
}
