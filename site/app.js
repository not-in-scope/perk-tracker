import { DATA_REPO } from './lib/config.js';
import { CorruptVaultError, MIN_PASSPHRASE_LENGTH, WrongPassphraseError, passphraseOk } from './lib/crypto.js';
import { prettyDate, todayIso } from './lib/periods.js';
import { allStatuses, defaultUseAmount, expiringSoon, feeCaptured, makeUsage, money } from './lib/perks.js';
import { AuthError, createStore } from './lib/store.js';
import { anniversaryOk, tokenOk } from './lib/validate.js';
import { addUsage, removeUsage, updateSettings } from './lib/vault.js';

const app = document.getElementById('app');

const KEYS = { token: 'perks.token', passphrase: 'perks.passphrase', backedUp: 'perks.backedUp' };

const MESSAGES = {
  start: 'The page could not start.',
  load: 'The vault could not be loaded.',
  corrupt: 'The vault file is damaged or from a newer version.',
  passphrase: 'That passphrase did not open the vault. Nothing was changed.',
  rejected: 'GitHub rejected the token. Create a new token and enter it here.',
  tokenShape: 'That does not look like a GitHub token.',
  passphraseLength: `The passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`,
  anniversary: 'Enter the anniversary as MM-DD.',
  save: 'The change could not be saved and was not stored.',
};

const REVOKE_DELAY_MS = 10000;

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
let saving = false;
let exported = false;

// The date the vault view was last drawn. It is null when no vault is shown.
let renderedOn = null;

const GROUPS = [
  ['monthly', 'This month'],
  ['semiannual', 'This half'],
  ['annual', 'This year'],
  ['rolling', 'When needed'],
];

function closeVault() {
  store = null;
  notice = '';
  partialFor = null;
  renderedOn = null;
}

function showSetup(message = '', token = '') {
  closeVault();
  app.innerHTML = `
    <h1>Perks</h1>
    <form id="setup" class="card">
      <p>Enter the GitHub token and passphrase for your vault. This browser keeps both.</p>
      <p id="setup-error" class="error" role="alert"${message ? '' : ' hidden'}>${esc(message)}</p>
      <label for="token">GitHub token</label>
      <input id="token" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(token)}" required>
      <label for="passphrase">Passphrase</label>
      <input id="passphrase" name="password" type="password" autocomplete="current-password" required>
      <button type="submit" class="primary">Open my perks</button>
    </form>`;
}

function showFailure(message, canSignOut) {
  closeVault();
  app.innerHTML = `
    <h1>Perks</h1>
    <p class="error" role="alert">${esc(message)}</p>
    <div class="actions">
      <button class="primary" data-action="retry">Try again</button>
      ${canSignOut ? '<button data-action="signout">Sign out on this device</button>' : ''}
    </div>`;
}

function showFieldError(id, message) {
  const target = document.getElementById(id);
  target.textContent = message;
  target.hidden = false;
}

// stored is true when the credentials came from this browser's storage.
async function openVaultWith(token, passphrase, stored) {
  if (!tokenOk(token)) return showSetup(MESSAGES.tokenShape, token);

  app.innerHTML = '<p class="muted">Loading your perks</p>';
  const candidate = createStore({ ...DATA_REPO, token, passphrase });

  try {
    await candidate.load();
  } catch (err) {
    if (err instanceof WrongPassphraseError) return showSetup(MESSAGES.passphrase, token);
    if (err instanceof AuthError) return showSetup(MESSAGES.rejected, token);

    const message = err instanceof CorruptVaultError ? MESSAGES.corrupt : MESSAGES.load;
    return stored ? showFailure(message, true) : showSetup(message, token);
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

function backupPrompt() {
  if (storage.get(KEYS.backedUp)) return '';
  return `
    <div class="card">
      <p>Export a backup. A lost passphrase cannot be recovered.</p>
      ${exported ? '<button data-action="backedup">I saved the backup</button>' : ''}
    </div>`;
}

function render() {
  const today = todayIso();
  const statuses = allStatuses(catalog, store.vault, today);
  const soon = expiringSoon(statuses, 30);
  const rest = statuses.filter((s) => !soon.includes(s));
  const fee = feeCaptured(catalog, store.vault, today);

  renderedOn = today;
  app.innerHTML = `
    <h1>Perks</h1>
    ${notice ? `<p class="error" role="alert">${esc(notice)}</p>` : ''}
    ${backupPrompt()}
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
      <p id="anniversary-error" class="error" role="alert" hidden></p>
    </form>
    <div class="actions">
      <button data-action="export">Export a backup</button>
      <button data-action="signout">Sign out on this device</button>
    </div>`;
}

// Redraws the vault view when the date has changed since it was drawn.
function refreshIfStale() {
  if (!store || renderedOn === todayIso()) return false;
  render();
  return true;
}

async function save(mutate) {
  const current = store;
  let failed = false;
  let rejected = false;

  saving = true;
  app.classList.add('busy');
  try {
    await current.update(mutate);
  } catch (err) {
    if (err instanceof AuthError) {
      rejected = true;
    } else {
      failed = true;
      try { await current.load(); } catch { /* keep showing the last loaded vault */ }
    }
  }
  saving = false;
  app.classList.remove('busy');

  // The vault was closed or replaced while the save ran.
  if (store !== current) return;

  if (rejected) return showSetup(MESSAGES.rejected, storage.get(KEYS.token) ?? '');

  notice = failed ? MESSAGES.save : '';
  partialFor = null;
  render();
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(store.vault, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `perk-tracker-backup-${todayIso()}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);

  exported = true;
  render();
}

function signOut() {
  storage.clear();
  exported = false;
  showSetup();
}

app.addEventListener('click', (event) => {
  if (saving) return;
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const { action, perk: perkId } = button.dataset;
  if (action === 'retry') return boot();
  if (action === 'signout') return signOut();

  if (!store || refreshIfStale()) return;

  const today = todayIso();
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
    render();
    document.getElementById(`amount-${perkId}`)?.focus();
    return;
  }
  if (action === 'cancel') {
    partialFor = null;
    return render();
  }
  if (action === 'export') return exportBackup();
  if (action === 'backedup') {
    storage.set(KEYS.backedUp, '1');
    return render();
  }
});

app.addEventListener('submit', (event) => {
  event.preventDefault();
  if (saving) return;
  const form = event.target;

  if (form.id === 'setup') {
    const token = form.elements.token.value.trim();
    const passphrase = form.elements.passphrase.value;
    if (!tokenOk(token)) return showFieldError('setup-error', MESSAGES.tokenShape);
    if (!passphraseOk(passphrase)) return showFieldError('setup-error', MESSAGES.passphraseLength);
    return openVaultWith(token, passphrase, false);
  }

  if (!store || refreshIfStale()) return;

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
    if (!anniversaryOk(anniversary)) return showFieldError('anniversary-error', MESSAGES.anniversary);
    return save((vault) => updateSettings(vault, { anniversary }));
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshIfStale();
});

window.addEventListener('pageshow', refreshIfStale);

async function start() {
  const token = storage.get(KEYS.token);
  const passphrase = storage.get(KEYS.passphrase);
  const stored = Boolean(token && passphrase);

  if (!catalog) {
    app.innerHTML = '<p class="muted">Loading your perks</p>';
    try {
      const res = await fetch('catalog.json');
      if (!res.ok) throw new Error('catalog');
      catalog = await res.json();
    } catch {
      return showFailure(stored ? MESSAGES.load : MESSAGES.start, stored);
    }
  }

  if (stored) return openVaultWith(token, passphrase, true);
  showSetup();
}

function boot() {
  start().catch(() => {
    closeVault();
    app.innerHTML = `<h1>Perks</h1><p class="error" role="alert">${MESSAGES.start}</p>`;
  });
}

boot();
