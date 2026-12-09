import { DATA_REPO } from './lib/config.js';
import { MIN_PASSPHRASE_LENGTH, WrongPassphraseError, passphraseOk } from './lib/crypto.js';
import { prettyDate, todayIso } from './lib/periods.js';
import { allStatuses, defaultUseAmount, expiringSoon, feeCaptured, makeUsage, money } from './lib/perks.js';
import { AuthError, createStore } from './lib/store.js';
import { addUsage, removeUsage, updateSettings } from './lib/vault.js';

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
let partialFor = null;
let notice = '';

const GROUPS = [
  ['monthly', 'This month'],
  ['semiannual', 'This half'],
  ['annual', 'This year'],
  ['rolling', 'When needed'],
];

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

function partialForm(status) {
  const id = esc(status.perk.id);
  return `
    <form class="inline" data-partial="${id}">
      <div class="field">
        <label for="amount-${id}">Amount used</label>
        <input id="amount-${id}" name="amount" type="number" inputmode="decimal" min="0.01" max="${status.remaining}" step="0.01" required>
      </div>
      <button type="submit" class="primary">Save</button>
      <button type="button" data-action="cancel">Cancel</button>
    </form>`;
}

function row(status) {
  const id = esc(status.perk.id);
  const name = `<span class="name">${esc(status.perk.name)}</span>`;

  if (status.rolling) {
    const sub = status.available
      ? `${money(status.perk.amount)} available`
      : `Used. Returns ${prettyDate(status.returns)}, ${status.returns.slice(0, 4)}`;
    const button = status.available
      ? `<button class="primary" data-action="use" data-perk="${id}">Mark used</button>`
      : `<button data-action="undo" data-perk="${id}">Undo</button>`;
    return `<li class="row"><div class="what">${name}<span class="sub">${sub}</span></div><div class="actions">${button}</div></li>`;
  }

  const done = status.remaining <= 0;
  const sub = done
    ? `Used ${money(status.used)}`
    : `${money(status.remaining)} left · use by ${prettyDate(status.period.end)}`;
  const days = `${status.daysLeft} day${status.daysLeft === 1 ? '' : 's'}`;
  const pill = done ? '' : `<span class="pill${status.daysLeft <= 7 ? ' urgent' : ''}">${days}</span>`;
  const buttons = [
    done ? '' : `<button class="primary" data-action="use" data-perk="${id}">Mark used</button>`,
    done ? '' : `<button data-action="partial" data-perk="${id}">Log amount</button>`,
    status.used > 0 ? `<button data-action="undo" data-perk="${id}">Undo</button>` : '',
  ].join('');

  return `
    <li class="row">
      <div class="what">${name}<span class="sub">${sub}</span></div>
      <div class="actions">${pill}${buttons}</div>
      ${partialFor === status.perk.id ? partialForm(status) : ''}
    </li>`;
}

function section(title, statuses) {
  if (statuses.length === 0) return '';
  return `<section><h2>${esc(title)}</h2><ul>${statuses.map(row).join('')}</ul></section>`;
}

function render() {
  const today = todayIso();
  const statuses = allStatuses(catalog, store.vault, today);
  const soon = expiringSoon(statuses, 30);
  const rest = statuses.filter((s) => !soon.includes(s));
  const fee = feeCaptured(catalog, store.vault, today);

  const backupPrompt = storage.get(KEYS.backedUp)
    ? ''
    : '<p class="card">Export a backup now. A lost passphrase cannot be recovered.</p>';

  app.innerHTML = `
    <h1>Perks</h1>
    ${notice ? `<p class="error" role="alert">${esc(notice)}</p>` : ''}
    ${backupPrompt}
    ${section('Expiring soon', soon)}
    ${GROUPS.map(([period, title]) => section(title, rest.filter((s) => s.perk.period === period))).join('')}
    <p class="total">Used this card year: ${money(fee.captured)}. Annual fee: ${money(fee.fee)}.</p>
    <form id="settings" class="card">
      <div class="inline">
        <div class="field">
          <label for="anniversary">Card anniversary, as MM-DD</label>
          <input id="anniversary" name="anniversary" pattern="(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])" value="${esc(store.vault.settings.anniversary)}" required>
        </div>
        <button type="submit">Save</button>
      </div>
    </form>
    <div class="actions">
      <button data-action="export">Export a backup</button>
      <button data-action="signout">Sign out on this device</button>
    </div>`;
}

async function save(mutate) {
  app.classList.add('busy');
  try {
    await store.update(mutate);
    notice = '';
  } catch (err) {
    if (err instanceof AuthError) {
      app.classList.remove('busy');
      return showSetup('GitHub rejected the token. Create a new token and enter it here.');
    }
    notice = 'The change could not be saved and was not stored.';
    try { await store.load(); } catch { /* keep showing the last loaded vault */ }
  }
  app.classList.remove('busy');
  partialFor = null;
  render();
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(store.vault, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `perk-tracker-backup-${todayIso()}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
  storage.set(KEYS.backedUp, '1');
  render();
}

app.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button || !store) return;

  const today = todayIso();
  const { action, perk: perkId } = button.dataset;
  const status = perkId ? allStatuses(catalog, store.vault, today).find((s) => s.perk.id === perkId) : null;

  // The row is stale when its credit ended after the last render.
  if (perkId && !status) return render();

  if (action === 'use') {
    const amount = defaultUseAmount(status);
    if (!(amount > 0)) return render();
    const entry = makeUsage(status.perk, amount, today, store.vault.settings.anniversary, crypto.randomUUID());
    return save((vault) => addUsage(vault, entry));
  }
  if (action === 'undo') {
    const last = status.entries.at(-1);
    if (last) return save((vault) => removeUsage(vault, last.id));
  }
  if (action === 'partial') {
    partialFor = perkId;
    return render();
  }
  if (action === 'cancel') {
    partialFor = null;
    return render();
  }
  if (action === 'export') return exportBackup();
  if (action === 'signout') {
    storage.clear();
    return showSetup();
  }
});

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

  if (form.dataset.partial) {
    const today = todayIso();
    const perk = catalog.perks.find((p) => p.id === form.dataset.partial);
    const amount = Math.round(Number(form.elements.amount.value) * 100) / 100;
    if (!perk || !Number.isFinite(amount) || amount <= 0) return;
    const entry = makeUsage(perk, amount, today, store.vault.settings.anniversary, crypto.randomUUID());
    return save((vault) => addUsage(vault, entry));
  }

  if (form.id === 'settings') {
    const anniversary = form.elements.anniversary.value;
    return save((vault) => updateSettings(vault, { anniversary }));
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
