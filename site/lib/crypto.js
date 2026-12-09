const ITERATIONS = 600000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const MIN_PASSPHRASE_LENGTH = 20;

export class WrongPassphraseError extends Error {
  constructor() {
    super('Wrong passphrase');
    this.name = 'WrongPassphraseError';
  }
}

export class CorruptVaultError extends Error {
  constructor() {
    super('The vault file is damaged or from a newer version');
    this.name = 'CorruptVaultError';
  }
}

export function passphraseOk(passphrase) {
  return typeof passphrase === 'string' && passphrase.length >= MIN_PASSPHRASE_LENGTH;
}

function toB64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromB64(text) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

async function deriveKey(passphrase, salt, iterations) {
  const bytes = encoder.encode(passphrase.normalize('NFKC'));
  const base = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function newKey(passphrase, iterations = ITERATIONS) {
  if (!passphraseOk(passphrase)) throw new Error('Passphrase is too short');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { key: await deriveKey(passphrase, salt, iterations), salt, iterations };
}

export async function sealVault(vault, keyInfo) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = encoder.encode(JSON.stringify(vault));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, keyInfo.key, plain);
  return JSON.stringify({
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iter: keyInfo.iterations,
    salt: toB64(keyInfo.salt),
    iv: toB64(iv),
    ct: toB64(new Uint8Array(cipher)),
  });
}

function parseEnvelope(envelopeText) {
  try {
    const envelope = JSON.parse(envelopeText);
    const known = envelope.v === 1
      && envelope.kdf === 'PBKDF2-SHA256'
      && Number.isInteger(envelope.iter)
      && envelope.iter > 0
      && [envelope.salt, envelope.iv, envelope.ct].every((field) => typeof field === 'string');
    if (!known) throw new CorruptVaultError();

    return {
      iter: envelope.iter,
      salt: fromB64(envelope.salt),
      iv: fromB64(envelope.iv),
      ct: fromB64(envelope.ct),
    };
  } catch {
    throw new CorruptVaultError();
  }
}

export async function openVault(envelopeText, passphrase) {
  const envelope = parseEnvelope(envelopeText);
  const { salt } = envelope;
  const key = await deriveKey(passphrase, salt, envelope.iter);

  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: envelope.iv }, key, envelope.ct);
  } catch {
    throw new WrongPassphraseError();
  }

  return {
    vault: JSON.parse(decoder.decode(plain)),
    keyInfo: { key, salt, iterations: envelope.iter },
  };
}
