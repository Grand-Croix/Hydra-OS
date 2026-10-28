import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../../__test__/load-corpus.js';
import { renderRequestSchema } from '../render-request.schema.js';

interface EnvelopeVector {
  name: string;
  group: string;
  notes: string;
  input: string;
  expected: Record<string, unknown>;
}

interface RenderRequestCorpus {
  version: string;
  vectors: EnvelopeVector[];
}

const corpus = loadCorpus<RenderRequestCorpus>({
  name: 'render-request-envelope-v1',
  sha256: '8907e4b2d2eed885b4f10162e7fd64eeb00c913130f3b6cfd51a76ff4cd5a7ab',
  minVectors: { vectors: 20 },
});

const isReject = (v: EnvelopeVector): boolean => v.expected.raises === 'ValidationError';

const BASE = {
  request_id: '550e8400-e29b-41d4-a716-446655440000',
  zone_id: '11111111-1111-4111-8111-111111111111',
  bridge_id: 'bridge-1',
};

describe('render-request-envelope-v1 corpus', () => {
  it('carries both accept and reject vectors', () => {
    expect(corpus.vectors.some(isReject)).toBe(true);
    expect(corpus.vectors.some((v) => !isReject(v))).toBe(true);
  });
});

describe('renderRequestSchema — corpus vectors', () => {
  it.each(corpus.vectors.map((v) => [v.name, v] as const))('%s', (_name, vector) => {
    const input = JSON.parse(vector.input);
    if (isReject(vector)) {
      expect(renderRequestSchema.safeParse(input).success, vector.notes).toBe(false);
    } else {
      expect(renderRequestSchema.parse(input), vector.notes).toEqual(vector.expected);
    }
  });
});

describe('renderRequestSchema — entity_id lives inside params', () => {
  it('rejects a top-level entity_id because the hub schema has none and it must ride inside params', () => {
    expect(renderRequestSchema.safeParse({ ...BASE, domain: 'device_record', entity_id: 'dev-1' }).success).toBe(false);
  });

  it('accepts entity_id folded into params and keeps the other params', () => {
    const env = renderRequestSchema.parse({
      ...BASE,
      domain: 'netplan',
      params: { entity_id: 'dev-1', phase: 'live' },
    });

    expect(env.params).toEqual({ entity_id: 'dev-1', phase: 'live' });
  });
});

describe('renderRequestSchema — domain is case-sensitive', () => {
  it('accepts the lowercase device_record domain', () => {
    expect(renderRequestSchema.parse({ ...BASE, domain: 'device_record' }).domain).toBe('device_record');
  });

  it('rejects DEVICE_RECORD so a mis-cased hub deploy cannot route to the wrong renderer', () => {
    expect(renderRequestSchema.safeParse({ ...BASE, domain: 'DEVICE_RECORD' }).success).toBe(false);
  });
});
