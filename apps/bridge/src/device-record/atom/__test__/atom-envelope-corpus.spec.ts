import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../../__test__/load-corpus.js';
import { atomEnvelopeFailedSchema, atomEnvelopeOkSchema, atomEnvelopeSchema } from '../atom-envelope.js';

interface EnvelopeVector {
  name: string;
  group: string;
  notes: string;
  input: string;
  expected: Record<string, unknown>;
}

interface AtomEnvelopeCorpus {
  version: string;
  vectors: EnvelopeVector[];
}

const corpus = loadCorpus<AtomEnvelopeCorpus>({
  name: 'atom-envelope-v1',
  sha256: '014f6dbf876e5598cb9456322488aaa6d1eca6793929e16d588d81f64299b8d5',
  minVectors: { vectors: 20 },
});

const ACCEPTED_BY_BRIDGE = new Set(['reject_request_id_non_uuid']);

const isReject = (v: EnvelopeVector): boolean => v.expected.raises === 'ValidationError';

const replayed = corpus.vectors.filter((v) => !ACCEPTED_BY_BRIDGE.has(v.name));
const divergent = corpus.vectors.filter((v) => ACCEPTED_BY_BRIDGE.has(v.name));
const acceptsWithStatus = (status: string) =>
  corpus.vectors.filter((v) => !isReject(v) && JSON.parse(v.input).status === status);

describe('atom-envelope-v1 corpus', () => {
  it('carries both accept and reject vectors', () => {
    expect(corpus.vectors.some(isReject)).toBe(true);
    expect(corpus.vectors.some((v) => !isReject(v))).toBe(true);
  });

  it('the divergent set names only vectors that exist in the corpus', () => {
    expect(divergent.map((v) => v.name).sort()).toEqual([...ACCEPTED_BY_BRIDGE].sort());
  });
});

describe('atomEnvelopeSchema — corpus vectors', () => {
  it.each(replayed.map((v) => [v.name, v] as const))('%s', (_name, vector) => {
    const input = JSON.parse(vector.input);
    if (isReject(vector)) {
      expect(atomEnvelopeSchema.safeParse(input).success, vector.notes).toBe(false);
    } else {
      expect(atomEnvelopeSchema.parse(input), vector.notes).toEqual(vector.expected);
    }
  });

  it.each(divergent.map((v) => [v.name, v] as const))(
    '%s is accepted because the bridge allows label-prefixed request ids',
    (_name, vector) => {
      expect(atomEnvelopeSchema.safeParse(JSON.parse(vector.input)).success).toBe(true);
    },
  );
});

describe('atomEnvelopeSchema — discriminator routing', () => {
  it('routes every ok-status accept vector to the ok variant', () => {
    const vectors = acceptsWithStatus('ok');

    expect(vectors.length).toBeGreaterThan(0);
    for (const vector of vectors) {
      const input = JSON.parse(vector.input);
      expect(atomEnvelopeSchema.parse(input), vector.name).toEqual(atomEnvelopeOkSchema.parse(input));
      expect(atomEnvelopeFailedSchema.safeParse(input).success, vector.name).toBe(false);
    }
  });

  it('routes every failed-status accept vector to the failed variant', () => {
    const vectors = acceptsWithStatus('failed');

    expect(vectors.length).toBeGreaterThan(0);
    for (const vector of vectors) {
      const input = JSON.parse(vector.input);
      expect(atomEnvelopeSchema.parse(input), vector.name).toEqual(atomEnvelopeFailedSchema.parse(input));
      expect(atomEnvelopeOkSchema.safeParse(input).success, vector.name).toBe(false);
    }
  });
});
