import { describe, expect, it } from 'vitest';

import { atomEnvelopeFailedSchema, atomEnvelopeOkSchema, atomEnvelopeSchema } from '../atom-envelope.js';

const REQUEST_ID = '550e8400-e29b-41d4-a716-446655440000';

describe('atomEnvelopeOkSchema / atomEnvelopeFailedSchema', () => {
  it('accepts an ok envelope carrying a string value and keeps every field', () => {
    const input = { status: 'ok', value: 'netplan-yaml-blob', written_at: 1730000000123, request_id: REQUEST_ID };

    expect(atomEnvelopeOkSchema.parse(input)).toEqual(input);
  });

  it('accepts an ok envelope carrying the phone-home creds object with a null request_id', () => {
    const creds = { cipher: 'abc123', signature: 'def456', expires_at: 9999 };

    const env = atomEnvelopeOkSchema.parse({ status: 'ok', value: creds, written_at: 1730000000000, request_id: null });

    expect(env.value).toEqual(creds);
    expect(env.request_id).toBeNull();
  });

  it('accepts a failed envelope and keeps its reason', () => {
    const input = { status: 'failed', reason: 'device not found', written_at: 1730000000000, request_id: REQUEST_ID };

    expect(atomEnvelopeFailedSchema.parse(input)).toEqual(input);
  });

  it('rejects an ok envelope with no value key while still accepting value null', () => {
    expect(atomEnvelopeOkSchema.safeParse({ status: 'ok', written_at: 1, request_id: null }).success).toBe(false);
    expect(atomEnvelopeOkSchema.safeParse({ status: 'ok', value: null, written_at: 1, request_id: null }).success).toBe(
      true,
    );
  });

  it('rejects a failed envelope with no reason', () => {
    expect(atomEnvelopeFailedSchema.safeParse({ status: 'failed', written_at: 1, request_id: null }).success).toBe(
      false,
    );
  });

  it('rejects an unknown field from a future hub on an ok envelope instead of dropping it', () => {
    const result = atomEnvelopeOkSchema.safeParse({
      status: 'ok',
      value: 'x',
      written_at: 1,
      request_id: null,
      novel_field_from_future_hub: 'x',
    });

    expect(result.success).toBe(false);
  });

  it('rejects an unknown field from a future hub on a failed envelope instead of dropping it', () => {
    const result = atomEnvelopeFailedSchema.safeParse({
      status: 'failed',
      reason: 'r',
      written_at: 1,
      request_id: null,
      novel_field_from_future_hub: 'x',
    });

    expect(result.success).toBe(false);
  });

  it('rejects a non-integer written_at, both string and float', () => {
    for (const writtenAt of ['not-a-number', 1.5]) {
      expect(
        atomEnvelopeOkSchema.safeParse({ status: 'ok', value: 'x', written_at: writtenAt, request_id: null }).success,
      ).toBe(false);
    }
  });

  it('accepts a label-prefixed request_id because the hub writes rotate:<tokenId> atoms', () => {
    const result = atomEnvelopeOkSchema.safeParse({
      status: 'ok',
      value: 'x',
      written_at: 1,
      request_id: 'rotate:9f1c',
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ status: 'ok', value: 'x', written_at: 1, request_id: 'rotate:9f1c' });
  });

  it('rejects an envelope with no written_at', () => {
    expect(atomEnvelopeOkSchema.safeParse({ status: 'ok', value: 'x', request_id: null }).success).toBe(false);
  });

  it('rejects a missing request_id key even though a null value is allowed', () => {
    expect(atomEnvelopeOkSchema.safeParse({ status: 'ok', value: 'x', written_at: 1 }).success).toBe(false);
    expect(atomEnvelopeOkSchema.safeParse({ status: 'ok', value: 'x', written_at: 1, request_id: null }).success).toBe(
      true,
    );
  });
});

describe('atomEnvelopeSchema', () => {
  it('routes status ok to the ok variant so value survives and reason is absent', () => {
    const env = atomEnvelopeSchema.parse({
      status: 'ok',
      value: 42,
      written_at: 1730000000000,
      request_id: REQUEST_ID,
    });

    expect(env).toEqual({ status: 'ok', value: 42, written_at: 1730000000000, request_id: REQUEST_ID });
    expect(env).not.toHaveProperty('reason');
  });

  it('routes status failed to the failed variant so reason survives and value is absent', () => {
    const env = atomEnvelopeSchema.parse({
      status: 'failed',
      reason: 'render error',
      written_at: 1730000000000,
      request_id: null,
    });

    expect(env).toEqual({ status: 'failed', reason: 'render error', written_at: 1730000000000, request_id: null });
    expect(env).not.toHaveProperty('value');
  });

  it('rejects an envelope with no status because the union cannot route it', () => {
    expect(atomEnvelopeSchema.safeParse({ value: 'x', written_at: 1, request_id: null }).success).toBe(false);
  });

  it('rejects an unknown status such as pending', () => {
    expect(
      atomEnvelopeSchema.safeParse({ status: 'pending', value: 'x', written_at: 1, request_id: null }).success,
    ).toBe(false);
  });
});
