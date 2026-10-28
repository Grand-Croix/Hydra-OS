import { z } from 'zod';

// Envelope-id coercion moved to the shared agent-channel package (the servicer needs it); re-exported for app consumers.
export { coerceEnvelopeId, hasEnvelopeId, type EnvelopeId } from '@repo/agent-channel-server';

export const jsonFlagSchema = z
  .unknown()
  .transform((value) => {
    if (value === null || value === undefined || value === false) return false;
    if (value === 0 || value === '') return false;
    if (typeof value === 'number') return !Number.isNaN(value);
    if (typeof value === 'string') return value.length > 0;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'object') return Object.keys(value as object).length > 0;
    return Boolean(value);
  })
  .pipe(z.boolean());

export function jsonFlag(value: unknown): boolean {
  return jsonFlagSchema.parse(value);
}
