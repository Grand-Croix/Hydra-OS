import { Buffer } from 'node:buffer';
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const HKDF_INFO = Buffer.from('brokkr-sso-client-secret-v1', 'utf8');
const PREFIX = 'enc:v1:';

function deriveKey(pepper: string): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(pepper, 'utf8'), Buffer.alloc(0), HKDF_INFO, KEY_BYTES));
}

export function isEncryptedSsoClientSecret(value: string): boolean {
  return value.startsWith(PREFIX);
}

export function encryptSsoClientSecret(pepper: string, plaintext: string): string {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(pepper), nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64');
}

export function decryptSsoClientSecret(pepper: string, value: string): string {
  if (!isEncryptedSsoClientSecret(value)) return value;
  const raw = Buffer.from(value.slice(PREFIX.length), 'base64');
  const nonce = raw.subarray(0, NONCE_BYTES);
  const tag = raw.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES);
  const ciphertext = raw.subarray(NONCE_BYTES + TAG_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(pepper), nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
