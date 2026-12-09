import { DATA_REPO } from './lib/config.js';
import { MIN_PASSPHRASE_LENGTH, WrongPassphraseError, passphraseOk } from './lib/crypto.js';
import { AuthError, createStore } from './lib/store.js';

const app = document.getElementById('app');

const KEYS = { token: 'perks.token', passphrase: 'perks.passphrase', backedUp: 'perks.backedUp' };

const storage = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* storage is unavailable */ }
  },
  clear() {
    try { Object.values(KEYS).forEach((key) => localStorage.removeItem(key)); } catch { /* storage is unavailable */ }
  },
};

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

let catalog = null;
let store = null;

function showSetup(message = '') {
  store = null;
  app.innerHTML = `
    <h1>Perks</h1>
    <form id="setup" class="card">
      <p>Enter the GitHub token and passphrase for your vault. This browser keeps both.</p>
      ${message ? `<p class="error" role="alert">${esc(message)}</p>` : ''}
      <label for="token">GitHub token</label>
      <input id="token" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required>
      <label for="passphrase">Passphrase</label>
      <input id="passphrase" name="password" type="password" autocomplete="current-password" required>
      <button type="submit" class="primary">Open my perks</button>
    </form>`;
}

async function openVaultWith(token, passphrase) {
  app.innerHTML = '<p class="muted">Loading your perks</p>';
  const candidate = createStore({ ...DATA_REPO, token, passphrase });

  try {
    await candidate.load();
  } catch (err) {
    if (err instanceof WrongPassphraseError) {
      return showSetup('That passphrase did not open the vault. Nothing was changed.');
    }
    if (err instanceof AuthError) {
      return showSetup('GitHub rejected the token. Create a new token and enter it here.');
    }
    return showSetup(`The vault could not be loaded. ${err.message}`);
  }

  store = candidate;
  storage.set(KEYS.token, token);
  storage.set(KEYS.passphrase, passphrase);
  render();
}

function render() {
  app.innerHTML = '<h1>Perks</h1><p class="muted">Vault opened.</p>';
}

app.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;

  if (form.id === 'setup') {
    const token = form.elements.token.value.trim();
    const passphrase = form.elements.passphrase.value;
    if (!passphraseOk(passphrase)) {
      return showSetup(`The passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
    }
    return openVaultWith(token, passphrase);
  }
});

async function start() {
  catalog = await (await fetch('catalog.json')).json();
  const token = storage.get(KEYS.token);
  const passphrase = storage.get(KEYS.passphrase);
  if (token && passphrase) return openVaultWith(token, passphrase);
  showSetup();
}

start().catch((err) => {
  app.innerHTML = `<h1>Perks</h1><p class="error" role="alert">The page could not start. ${esc(err.message)}</p>`;
});
