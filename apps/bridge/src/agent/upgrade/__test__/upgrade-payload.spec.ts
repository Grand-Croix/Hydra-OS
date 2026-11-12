import { describe, expect, expectTypeOf, it } from 'vitest';

import { loadCorpus } from '../../../__test__/load-corpus.js';
import { buildUpgradePayload, type UpgradePayload, type UpgradePayloadInput } from '../upgrade-payload.js';

interface UpgradePayloadVector {
  name: string;
  comment: string;
  input: {
    sha: string;
    expected_version: string;
    unit_sha?: string | null;
    config_sha?: string | null;
  };
  expected: {
    payload: Record<string, string>;
    keys_in_order: string[];
  };
}

interface UpgradePayloadCorpus {
  version: string;
  vectors: UpgradePayloadVector[];
}

const corpus = loadCorpus<UpgradePayloadCorpus>({
  name: 'agent-upgrade-payload-v1',
  sha256: '2861cbd5f89f0e4eecd52cebb7c285f2502f78f5a7424713f564096ac87c453f',
  minVectors: { vectors: 46 },
});

const cases = corpus.vectors.map((v) => [v.name, v] as const);

function build(vector: UpgradePayloadVector): UpgradePayload {
  return buildUpgradePayload({
    sha: vector.input.sha,
    expectedVersion: vector.input.expected_version,
    unitSha: vector.input.unit_sha,
    configSha: vector.input.config_sha,
  });
}

describe('agent-upgrade-payload-v1 corpus integrity', () => {
  it('names every vector uniquely', () => {
    const names = corpus.vectors.map((v) => v.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('covers all four unit and config sha presence combinations', () => {
    const seen = new Set(
      corpus.vectors.map((v) => {
        const payload = build(v);
        return `${'unit_sha256' in payload}/${'config_sha256' in payload}`;
      }),
    );
    expect(seen).toStrictEqual(new Set(['true/true', 'true/false', 'false/true', 'false/false']));
  });
});

describe('agent-upgrade-payload-v1 parity', () => {
  it.each(cases)('payload: %s', (_name, vector) => {
    expect(build(vector), vector.comment).toStrictEqual(vector.expected.payload);
  });

  it.each(cases)('key order: %s', (_name, vector) => {
    expect(Object.keys(build(vector)), vector.comment).toStrictEqual(vector.expected.keys_in_order);
  });

  it('always emits sha256 then expected_version first', () => {
    for (const vector of corpus.vectors) {
      expect(Object.keys(build(vector)).slice(0, 2), vector.name).toStrictEqual(['sha256', 'expected_version']);
    }
  });

  it('emits unit_sha256 and config_sha256 only for truthy inputs', () => {
    for (const vector of corpus.vectors) {
      const payload = build(vector);
      expect('unit_sha256' in payload, vector.name).toBe(Boolean(vector.input.unit_sha));
      expect('config_sha256' in payload, vector.name).toBe(Boolean(vector.input.config_sha));
    }
  });

  it('passes every value through unchanged', () => {
    for (const vector of corpus.vectors) {
      const payload = build(vector);
      expect(payload.sha256, vector.name).toBe(vector.input.sha);
      expect(payload.expected_version, vector.name).toBe(vector.input.expected_version);
      if (vector.input.unit_sha) expect(payload.unit_sha256, vector.name).toBe(vector.input.unit_sha);
      if (vector.input.config_sha) expect(payload.config_sha256, vector.name).toBe(vector.input.config_sha);
    }
  });
});

describe('buildUpgradePayload direct invariants', () => {
  it('builds the two-key payload for required inputs only', () => {
    const payload = buildUpgradePayload({ sha: 'x', expectedVersion: 'v' });
    expect(payload).toStrictEqual({ sha256: 'x', expected_version: 'v' });
    expect(Object.keys(payload)).toStrictEqual(['sha256', 'expected_version']);
  });

  it('builds the four-key payload in wire order', () => {
    const payload = buildUpgradePayload({ sha: 'x', expectedVersion: 'v', unitSha: 'u', configSha: 'c' });
    expect(payload).toStrictEqual({ sha256: 'x', expected_version: 'v', unit_sha256: 'u', config_sha256: 'c' });
    expect(Object.keys(payload)).toStrictEqual(['sha256', 'expected_version', 'unit_sha256', 'config_sha256']);
  });

  it.each([[''], [null]])('omits unit_sha256 for %j', (falsy) => {
    const payload = buildUpgradePayload({ sha: 'x', expectedVersion: 'v', unitSha: falsy, configSha: 'c' });
    expect('unit_sha256' in payload).toBe(false);
    expect(payload.config_sha256).toBe('c');
  });

  it.each([[''], [null]])('omits config_sha256 for %j', (falsy) => {
    const payload = buildUpgradePayload({ sha: 'x', expectedVersion: 'v', unitSha: 'u', configSha: falsy });
    expect('config_sha256' in payload).toBe(false);
    expect(payload.unit_sha256).toBe('u');
  });

  it('accepts only a single named-field object', () => {
    expectTypeOf(buildUpgradePayload).parameters.toEqualTypeOf<[UpgradePayloadInput]>();
  });

  it('returns a new object on every call', () => {
    const a = buildUpgradePayload({ sha: 'x', expectedVersion: 'v' });
    const b = buildUpgradePayload({ sha: 'x', expectedVersion: 'v' });
    expect(a).toStrictEqual(b);
    expect(a).not.toBe(b);
    a.unit_sha256 = 'mutated';
    expect('unit_sha256' in b).toBe(false);
  });

  it('includes config_sha256 alongside unit_sha256 for full 64-char shas', () => {
    const payload = buildUpgradePayload({
      sha: 'a'.repeat(64),
      expectedVersion: 'v2',
      unitSha: 'b'.repeat(64),
      configSha: 'c'.repeat(64),
    });
    expect(payload).toStrictEqual({
      sha256: 'a'.repeat(64),
      expected_version: 'v2',
      unit_sha256: 'b'.repeat(64),
      config_sha256: 'c'.repeat(64),
    });
  });

  it('omits both optional shas when neither is given', () => {
    expect(buildUpgradePayload({ sha: 'a'.repeat(64), expectedVersion: 'v2' })).toStrictEqual({
      sha256: 'a'.repeat(64),
      expected_version: 'v2',
    });
  });
});
