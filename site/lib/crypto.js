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
  const base = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function newKey(passphrase, iterations = ITERATIONS) {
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

export async function openVault(envelopeText, passphrase) {
  const envelope = JSON.parse(envelopeText);
  const salt = fromB64(envelope.salt);
  const key = await deriveKey(passphrase, salt, envelope.iter);

  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(envelope.iv) }, key, fromB64(envelope.ct));
  } catch {
    throw new WrongPassphraseError();
  }

  return {
    vault: JSON.parse(decoder.decode(plain)),
    keyInfo: { key, salt, iterations: envelope.iter },
  };
}
