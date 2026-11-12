import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../__test__/load-corpus.js';
import {
  AGENT_TOKEN_DEVICE_PREFIX,
  AGENT_TOKEN_DISCOVERY_PREFIX,
  AGENT_TOKEN_HASH_PREFIX,
  deviceKey,
  discoveryKey,
  hashKey,
  hashToken,
  serializeTokenPayload,
} from '../agent-token-codec.js';

type StringVectorType = 'hash' | 'hash_key' | 'device_key' | 'discovery_key';

interface StringVector {
  type: StringVectorType;
  name: string;
  input: string;
  expected: string;
}

interface EnvelopeVector {
  type: 'json_envelope';
  name: string;
  payload: Record<string, unknown>;
  expected_serialized: string;
}

interface TokenHashCorpus {
  version: string;
  redis_key_prefixes: { hash: string; device: string; discovery: string };
  vectors: (StringVector | EnvelopeVector)[];
}

const corpus = loadCorpus<TokenHashCorpus>({
  name: 'agent-token-hash-v1',
  sha256: 'b778856456c5b71458af806a26e36ebfa09e4792ffd322a585aab9b1a30bf13f',
  minVectors: {},
});

function stringCases(type: StringVectorType): (readonly [string, StringVector])[] {
  return corpus.vectors.flatMap((v) => (v.type !== 'json_envelope' && v.type === type ? [[v.name, v] as const] : []));
}

const envelopeCases = corpus.vectors.flatMap((v) => (v.type === 'json_envelope' ? [[v.name, v] as const] : []));

describe('agent-token-hash-v1 corpus integrity', () => {
  it('derives the redis key prefixes the hub and python bridge use', () => {
    expect(hashKey('')).toBe(corpus.redis_key_prefixes.hash);
    expect(deviceKey('')).toBe(corpus.redis_key_prefixes.device);
    expect(discoveryKey('')).toBe(corpus.redis_key_prefixes.discovery);
    expect(AGENT_TOKEN_HASH_PREFIX).toBe(corpus.redis_key_prefixes.hash);
    expect(AGENT_TOKEN_DEVICE_PREFIX).toBe(corpus.redis_key_prefixes.device);
    expect(AGENT_TOKEN_DISCOVERY_PREFIX).toBe(corpus.redis_key_prefixes.discovery);
  });

  it('carries every vector type', () => {
    expect(new Set(corpus.vectors.map((v) => v.type))).toStrictEqual(
      new Set(['hash', 'hash_key', 'device_key', 'discovery_key', 'json_envelope']),
    );
  });
});

describe('agent-token-hash-v1 parity', () => {
  it.each(stringCases('hash'))('hashToken: %s', (_name, vector) => {
    expect(hashToken(vector.input)).toBe(vector.expected);
  });

  it.each(stringCases('hash_key'))('hashKey: %s', (_name, vector) => {
    expect(hashKey(vector.input)).toBe(vector.expected);
  });

  it.each(stringCases('device_key'))('deviceKey: %s', (_name, vector) => {
    expect(deviceKey(vector.input)).toBe(vector.expected);
  });

  it.each(stringCases('discovery_key'))('discoveryKey: %s', (_name, vector) => {
    expect(discoveryKey(vector.input)).toBe(vector.expected);
  });

  it.each(envelopeCases)('serializeTokenPayload: %s', (_name, vector) => {
    expect(serializeTokenPayload(vector.payload)).toBe(vector.expected_serialized);
  });
});
