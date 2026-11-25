import { isRecord, redactPayload } from '@repo/utils';

// Masked by name so they stay masked whatever the shared key pattern matches
const REDACTED_LIFECYCLE_FIELDS = ['user_data', 'pubkeys', 'password_hash', 'server_token'] as const;

export function redactPayloadForLog(payload: unknown): unknown {
  if (!isRecord(payload)) {
    return payload;
  }
  const redacted = redactPayload(payload, { maxBytes: Number.POSITIVE_INFINITY });
  if (!isRecord(redacted)) {
    return redacted;
  }
  const lifecycle = payload.lifecycle_data;
  const redLc = redacted.lifecycle_data;
  if (isRecord(lifecycle) && isRecord(redLc)) {
    for (const field of REDACTED_LIFECYCLE_FIELDS) {
      if (field in lifecycle) {
        const value = lifecycle[field];
        redLc[field] = Array.isArray(value) ? `<redacted: ${value.length} items>` : '<redacted>';
      }
    }
  }
  return redacted;
}
