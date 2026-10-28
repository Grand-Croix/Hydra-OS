import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../__test__/load-corpus.js';
import { parsePeerIp } from '../peer-parse';

interface PeerParseVector {
  name: string;
  peer: unknown;
  expected: string | null;
  branch: string;
}

interface GrpcPeerParseCorpus {
  version: string;
  vectors: PeerParseVector[];
}

const corpus = loadCorpus<GrpcPeerParseCorpus>({
  name: 'grpc-peer-parse-v1',
  sha256: '5b36b203acf86f10ad8a516843d0d7c36dd143b9083da1814e9c2b028415d5af',
  minVectors: { vectors: 40 },
});

describe('grpc-peer-parse-v1 replay against parsePeerIp', () => {
  it.each(corpus.vectors.map((v) => [v.name, v] as const))('%s', (_name, v) => {
    expect(parsePeerIp(v.peer)).toBe(v.expected);
  });

  it('vector names are unique', () => {
    const names = corpus.vectors.map((v) => v.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
