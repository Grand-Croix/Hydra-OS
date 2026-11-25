import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

import { isRecord } from '@repo/utils';

const MAX_AGE_SECONDS = 300;
const FUTURE_SKEW_SECONDS = 60;
const VERSION = 1;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const AEAD_INFO = Buffer.from('brokkr-bridge-local-aead-v1', 'utf8');

export interface ZctrlLocalRouting {
  job_id: string;
  job_name: string;
  queue_name: string;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!isRecord(value)) return value;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) sorted[key] = sortKeys(value[key]);
  return sorted;
}

function deriveKey(key: Buffer, info: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), info, KEY_BYTES));
}

function canonicalBytes(payload: Record<string, unknown>, routing: ZctrlLocalRouting, ts: string): Buffer {
  return Buffer.from(
    JSON.stringify({
      job_id: routing.job_id,
      job_name: routing.job_name,
      payload: sortKeys(payload),
      queue_name: routing.queue_name,
      ts,
      v: VERSION,
    }),
    'utf8',
  );
}

function aadBytes(routing: ZctrlLocalRouting, ts: string): Buffer {
  return Buffer.from(
    JSON.stringify({
      job_id: routing.job_id,
      job_name: routing.job_name,
      queue_name: routing.queue_name,
      ts,
      v: VERSION,
    }),
    'utf8',
  );
}

function validateTimestamp(ts: string): void {
  if (!/^\d+$/.test(ts)) throw new Error('Invalid zone-controller-local timestamp');
  const timestamp = Number(ts);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(timestamp) || now - timestamp > MAX_AGE_SECONDS || timestamp - now > FUTURE_SKEW_SECONDS) {
    throw new Error('Zone-controller-local timestamp is outside the allowed window');
  }
}

export function sealZctrlLocalJob(
  key: Buffer,
  payload: Record<string, unknown>,
  routing: ZctrlLocalRouting,
): Record<string, unknown> {
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(key, AEAD_INFO), nonce);
  cipher.setAAD(aadBytes(routing, ts));
  const ciphertext = Buffer.concat([cipher.update(canonicalBytes(payload, routing, ts)), cipher.final()]);
  return {
    __bridge_local: true,
    __bridge_local_v: VERSION,
    __bridge_local_ts: ts,
    __bridge_local_nonce: nonce.toString('base64'),
    __bridge_local_ciphertext: ciphertext.toString('base64'),
    __bridge_local_tag: cipher.getAuthTag().toString('base64'),
  };
}

export function openZctrlLocalJob(
  key: Buffer,
  envelope: Record<string, unknown>,
  routing: ZctrlLocalRouting,
): Record<string, unknown> {
  const ts = envelope.__bridge_local_ts;
  if (typeof ts !== 'string') {
    throw new Error('Zone-controller-local timestamp is missing');
  }
  validateTimestamp(ts);
  if (
    envelope.__bridge_local_v !== VERSION ||
    typeof envelope.__bridge_local_nonce !== 'string' ||
    typeof envelope.__bridge_local_ciphertext !== 'string' ||
    typeof envelope.__bridge_local_tag !== 'string'
  ) {
    throw new Error('Zone-controller-local encryption fields are missing');
  }
  const nonce = Buffer.from(envelope.__bridge_local_nonce, 'base64');
  const tag = Buffer.from(envelope.__bridge_local_tag, 'base64');
  if (nonce.length !== NONCE_BYTES || tag.length !== TAG_BYTES) {
    throw new Error('Zone-controller-local encryption fields are invalid');
  }
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(key, AEAD_INFO), nonce);
  decipher.setAAD(aadBytes(routing, ts));
  decipher.setAuthTag(tag);
  const decoded = Buffer.concat([
    decipher.update(Buffer.from(envelope.__bridge_local_ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  const parsed: unknown = JSON.parse(decoded);
  if (!isRecord(parsed) || !isRecord(parsed.payload)) throw new Error('Zone-controller-local payload is invalid');
  return parsed.payload;
}
