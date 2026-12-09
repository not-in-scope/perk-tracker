import { DATA_REPO } from './lib/config.js';
import { CorruptVaultError, MIN_PASSPHRASE_LENGTH, WrongPassphraseError, passphraseOk } from './lib/crypto.js';
import { addDays, prettyDate, todayIso } from './lib/periods.js';
import { allStatuses, defaultUseAmount, expiringSoon, feeCaptured, makeUsage, money } from './lib/perks.js';
import { AuthError, createStore } from './lib/store.js';
import { anniversaryOk, tokenOk } from './lib/validate.js';
import { activatedIds, addUsage, removeUsage, setActivated, updateSettings } from './lib/vault.js';

const app = document.getElementById('app');

const KEYS = { token: 'perks.token', passphrase: 'perks.passphrase', backedUp: 'perks.backedUp' };

const MESSAGES = {
  start: 'The page could not start.',
  load: 'Your credits could not be loaded.',
  corrupt: 'The saved file is damaged or from a newer version.',
  passphrase: 'That passphrase did not unlock your credits. Nothing was changed.',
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

const CARD_NAME = 'Chase Sapphire Reserve';

const GROUPS = [
  ['monthly', 'Monthly credits'],
  ['semiannual', 'Twice a year'],
  ['annual', 'Once a year'],
  ['rolling', 'Every few years'],
];

const fullDate = (iso) => `${prettyDate(iso)}, ${iso.slice(0, 4)}`;

function masthead(extra = '') {
  return `
    <header class="mast">
      <p class="eyebrow">${esc(catalog?.card ?? CARD_NAME)}</p>
      <h1>Card credits</h1>
      ${extra}
    </header>`;
}

function closeVault() {
  store = null;
  notice = '';
  partialFor = null;
  renderedOn = null;
}

function showSetup(message = '', token = '') {
  closeVault();
  app.innerHTML = `
    ${masthead()}
    <form id="setup" class="card setup-card">
      <div class="setup-head">
        <h2>Open your tracker</h2>
        <p>This browser saves both and uses them to unlock your encrypted file in <code>${esc(DATA_REPO.repo)}</code>.</p>
      </div>
      <p id="setup-error" class="error" role="alert"${message ? '' : ' hidden'}>${esc(message)}</p>
      <div class="field">
        <label for="token">GitHub token</label>
        <div class="input-wrap">
          <input id="token" class="masked" name="username" autocomplete="username" placeholder="github_pat_..." autocapitalize="none" spellcheck="false" value="${esc(token)}" required>
          <button type="button" class="toggle-btn" data-toggle="token" aria-pressed="false">Show</button>
        </div>
        <p class="hint">A fine-grained token with Contents read and write access.</p>
      </div>
      <div class="field">
        <label for="passphrase">Passphrase</label>
        <div class="input-wrap">
          <input id="passphrase" name="password" type="password" autocomplete="current-password" placeholder="5+ random words" required>
          <button type="button" class="toggle-btn" data-toggle="passphrase" aria-pressed="false">Show</button>
        </div>
        <p class="hint">At least ${MIN_PASSPHRASE_LENGTH} characters.</p>
      </div>
      <button type="submit" class="primary wide">Open my credits</button>
    </form>
    <p class="setup-foot">Encrypted in your browser before anything reaches GitHub.</p>`;
}

function showFailure(message, canSignOut) {
  closeVault();
  app.innerHTML = `
    ${masthead()}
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

  app.innerHTML = `${masthead()}<div class="card"><p class="muted">Loading your credits…</p></div>`;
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

function cadence(perk) {
  const amount = money(perk.amount);
  if (perk.period === 'monthly') return `${amount} a month`;
  if (perk.period === 'semiannual') return `${amount} every six months`;
  if (perk.period === 'rolling') return `${amount} every ${perk.rollingYears} years`;
  return perk.anchor === 'anniversary' ? `${amount} a card year` : `${amount} a calendar year`;
}

function row(status) {
  const { perk } = status;
  const id = esc(perk.id);
  const name = `<span class="name">${esc(perk.name)}</span>`;

  if (status.rolling) {
    const sub = status.available ? cadence(perk) : `${cadence(perk)} · returns ${fullDate(status.returns)}`;
    const undo = `<button class="quiet" data-action="undo" data-perk="${id}">Undo</button>`;
    const amount = status.available
      ? `<span class="figure">${money(perk.amount)}</span><span class="cap">available</span>`
      : `<span class="check">Used</span>${undo}`;
    const actions = status.available
      ? `<div class="actions"><span class="spacer"></span><button class="primary" data-action="use" data-perk="${id}">Mark used</button></div>`
      : '';
    return `
      <li class="perk${status.available ? '' : ' done'}">
        <div class="top"><div class="what">${name}<span class="sub">${sub}</span></div><div class="amount">${amount}</div></div>
        ${actions}
      </li>`;
  }

  const done = status.remaining <= 0;
  const renews = !perk.ends || perk.ends > status.period.end;
  const parts = [cadence(perk)];
  if (done && renews) parts.push(`next credit ${prettyDate(addDays(status.period.end, 1))}`);
  if (!done && status.used > 0) parts.push(`${money(status.used)} used`);
  if (!done) parts.push(`use by ${prettyDate(status.period.end)}`);

  const undo = status.used > 0 ? `<button class="quiet" data-action="undo" data-perk="${id}">Undo</button>` : '';
  const amount = done
    ? `<span class="check">Used</span>${undo}`
    : `<span class="figure">${money(status.remaining)}</span><span class="cap">left</span>`;
  const meter = !done && status.used > 0
    ? `<progress class="meter" value="${status.used}" max="${perk.amount}" aria-label="${esc(perk.name)} used"></progress>`
    : '';
  const days = `${status.daysLeft} day${status.daysLeft === 1 ? '' : 's'} left`;
  const pill = done ? '' : `<span class="pill${status.daysLeft <= 7 ? ' urgent' : ''}">${days}</span>`;
  const actions = done ? '' : `
      <div class="actions">
        ${pill}<span class="spacer"></span>${undo}
        <button data-action="partial" data-perk="${id}">Log amount</button>
        <button class="primary" data-action="use" data-perk="${id}">Mark used</button>
      </div>`;

  return `
    <li class="perk${done ? ' done' : ''}">
      <div class="top"><div class="what">${name}<span class="sub">${parts.join(' · ')}</span></div><div class="amount">${amount}</div></div>
      ${meter}
      ${actions}
      ${partialFor === perk.id ? partialForm(status) : ''}
    </li>`;
}

function section(title, statuses) {
  if (statuses.length === 0) return '';
  return `<section><h2>${esc(title)}</h2><ul>${statuses.map(row).join('')}</ul></section>`;
}

function activationRow(item, done) {
  const id = esc(item.id);
  const by = !done && item.deadline ? ` Activate by ${fullDate(item.deadline)}.` : '';
  const side = done
    ? `<span class="check">Done</span><button class="quiet" data-action="deactivate" data-item="${id}">Undo</button>`
    : `<button data-action="activate" data-item="${id}">Mark done</button>`;
  return `
    <li class="perk${done ? ' done' : ''}">
      <div class="top"><div class="what"><span class="name">${esc(item.name)}</span><span class="sub">${esc(item.note)}${by}</span></div><div class="amount">${side}</div></div>
    </li>`;
}

// An open item leaves the list after its deadline or the benefit's end date.
function activationSection(today) {
  const done = activatedIds(store.vault);
  const items = (catalog.activations ?? []).filter((a) => done.includes(a.id) || today <= (a.deadline ?? a.ends ?? today));
  if (items.length === 0) return '';

  const open = items.filter((a) => !done.includes(a.id));
  const closed = items.filter((a) => done.includes(a.id));
  return `<section><h2>Activate once</h2><ul>${[...open.map((a) => activationRow(a, false)), ...closed.map((a) => activationRow(a, true))].join('')}</ul></section>`;
}

function backupPrompt() {
  if (storage.get(KEYS.backedUp)) return '';
  return `
    <div class="card callout">
      <p>Export a backup. A lost passphrase cannot be recovered.</p>
      <div class="actions">
        <button data-action="export">Export a backup</button>
        ${exported ? '<button class="primary" data-action="backedup">I saved the backup</button>' : ''}
      </div>
    </div>`;
}

function render() {
  const today = todayIso();
  const statuses = allStatuses(catalog, store.vault, today);
  const soon = expiringSoon(statuses, 30);
  const rest = statuses.filter((s) => !soon.includes(s));
  const fee = feeCaptured(catalog, store.vault, today);

  const open = statuses.reduce((sum, s) => sum + (s.rolling ? 0 : s.remaining), 0);

  const summary = `
    <dl class="tally">
      <div><dt>Left to use now</dt><dd>${money(Math.round(open * 100) / 100)}</dd></div>
      <div><dt>Used this card year</dt><dd>${money(fee.captured)}</dd></div>
      <div><dt>Annual fee</dt><dd>${money(fee.fee)}</dd></div>
    </dl>
    <progress class="meter" value="${Math.min(fee.captured, fee.fee)}" max="${fee.fee}" aria-label="Credits used against the annual fee"></progress>
    <p class="cap">Card year ${fullDate(fee.yearStart)} to ${fullDate(fee.yearEnd)}</p>`;

  renderedOn = today;
  app.innerHTML = `
    ${masthead(summary)}
    ${notice ? `<p class="error" role="alert">${esc(notice)}</p>` : ''}
    ${backupPrompt()}
    ${section('Use in the next 30 days', soon)}
    ${GROUPS.map(([period, title]) => section(title, rest.filter((s) => s.perk.period === period))).join('')}
    ${activationSection(today)}
    <details class="card">
      <summary>Settings and backup</summary>
      <form id="settings">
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
      </div>
    </details>`;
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
  const toggle = event.target.closest('button[data-toggle]');
  if (toggle) {
    const input = document.getElementById(toggle.dataset.toggle);
    if (!input) return;

    // The token stays a text field so password managers save it as the username.
    const masksByStyle = input.id === 'token';
    const show = masksByStyle ? input.classList.contains('masked') : input.type === 'password';
    if (masksByStyle) input.classList.toggle('masked', !show);
    else input.type = show ? 'text' : 'password';
    toggle.textContent = show ? 'Hide' : 'Show';
    toggle.setAttribute('aria-pressed', String(show));
    return;
  }

  if (saving) return;
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const { action, perk: perkId, item: itemId } = button.dataset;
  if (action === 'retry') return boot();
  if (action === 'signout') return signOut();

  if (!store || refreshIfStale()) return;

  if (action === 'activate' || action === 'deactivate') {
    if (!catalog.activations?.some((a) => a.id === itemId)) return render();
    return save((vault) => setActivated(vault, itemId, action === 'activate'));
  }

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
    app.innerHTML = `${masthead()}<div class="card"><p class="muted">Loading your credits…</p></div>`;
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
    app.innerHTML = `${masthead()}<p class="error" role="alert">${MESSAGES.start}</p>`;
  });
}

boot();
