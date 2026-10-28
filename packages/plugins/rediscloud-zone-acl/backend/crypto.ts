import { Buffer } from 'node:buffer';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export type SecretField = 'password' | 'encKey';

function deriveKey(kekHex: string): Buffer {
  const key = Buffer.from(kekHex, 'hex');
  if (key.length !== KEY_BYTES) {
    throw new Error(`KEK must be ${KEY_BYTES} bytes; got ${key.length}`);
  }
  return key;
}

function aad(zoneId: string, field: SecretField): Buffer {
  return Buffer.from(`rediscloud-zone-acl/v1/${zoneId}/${field}`, 'utf8');
}

export function wrapSecret(kekHex: string, zoneId: string, field: SecretField, plaintext: string): string {
  const key = deriveKey(kekHex);
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(aad(zoneId, field));
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64');
}

export function unwrapSecret(kekHex: string, zoneId: string, field: SecretField, blob: string): string {
  const key = deriveKey(kekHex);
  const raw = Buffer.from(blob, 'base64');
  const nonce = raw.subarray(0, NONCE_BYTES);
  const tag = raw.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES);
  const ciphertext = raw.subarray(NONCE_BYTES + TAG_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAAD(aad(zoneId, field));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
