import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../__test__/load-corpus.js';
import {
  BEGIN_MARKER,
  END_MARKER,
  isSafeOperatorEnvEntry,
  MarkerImbalanceError,
  mergeOperatorEnv,
} from '../agent-unit-render-startup.service.js';

interface AcceptVector {
  name: string;
  description: string;
  input: string;
  env: Record<string, string>;
  expected: string;
  idempotent?: boolean;
}

interface RejectVector {
  name: string;
  description: string;
  input: string;
  env: Record<string, string>;
  reject_reason: string;
}

interface EnvMergeCorpus {
  version: string;
  constants: { BEGIN_MARKER: string; END_MARKER: string };
  vectors: (AcceptVector | RejectVector)[];
}

const SPACE_REJECTING = ['value_with_equals_and_spaces'] as const;

const corpus = loadCorpus<EnvMergeCorpus>({
  name: 'agent-unit-env-merge-v1',
  sha256: 'b56d8a2626ced2e973ee6248dc199702c37f9e676dd13e2f4d4683c0aa59e099',
  minVectors: { vectors: 21 },
});

const spaceRejecting = new Set<string>(SPACE_REJECTING);
const acceptVectors = corpus.vectors.flatMap((v) => ('expected' in v ? [v] : []));
const rejectVectors = corpus.vectors.flatMap((v) => ('reject_reason' in v ? [v] : []));
const parityVectors = acceptVectors.filter((v) => !spaceRejecting.has(v.name));
const overrideVectors = acceptVectors.filter((v) => spaceRejecting.has(v.name));
const idempotentVectors = acceptVectors.filter((v) => v.idempotent !== false);
const driftingVectors = acceptVectors.filter((v) => v.idempotent === false);

describe('agent-unit-env-merge-v1 corpus integrity', () => {
  it('carries at least 18 accept and 3 reject vectors', () => {
    expect(acceptVectors.length).toBeGreaterThanOrEqual(18);
    expect(rejectVectors.length).toBeGreaterThanOrEqual(3);
  });

  it('uses the same begin and end markers as the corpus', () => {
    expect(BEGIN_MARKER).toBe(corpus.constants.BEGIN_MARKER);
    expect(END_MARKER).toBe(corpus.constants.END_MARKER);
  });

  it('lists only corpus vectors as space-rejecting overrides', () => {
    expect(overrideVectors.map((v) => v.name)).toStrictEqual([...SPACE_REJECTING]);
  });

  it('pins at least one non-idempotent vector', () => {
    expect(driftingVectors.length).toBeGreaterThanOrEqual(1);
  });
});

describe('agent-unit-env-merge-v1 parity', () => {
  it.each(parityVectors.map((v) => [v.name, v] as const))('merge: %s', (_name, vector) => {
    expect(mergeOperatorEnv(vector.input, vector.env), vector.description).toBe(vector.expected);
  });

  it.each(overrideVectors.map((v) => [v.name, v] as const))(
    '%s drops the spaced value instead of emitting a second systemd variable',
    (_name, vector) => {
      const merged = mergeOperatorEnv(vector.input, vector.env);
      expect(merged).toBe(mergeOperatorEnv(vector.input, {}));
      expect(merged).not.toBe(vector.expected);
      expect(merged).not.toContain('Environment=');
      for (const [key, value] of Object.entries(vector.env)) {
        expect(isSafeOperatorEnvEntry(key, value), key).toBe(false);
      }
    },
  );

  it.each(rejectVectors.map((v) => [v.name, v] as const))('rejects %s', (_name, vector) => {
    expect(() => mergeOperatorEnv(vector.input, vector.env), vector.reject_reason).toThrow(MarkerImbalanceError);
  });

  it.each(idempotentVectors.map((v) => [v.name, v] as const))('idempotent: %s', (_name, vector) => {
    const once = mergeOperatorEnv(vector.input, vector.env);
    expect(mergeOperatorEnv(once, vector.env)).toBe(once);
  });

  it.each(driftingVectors.map((v) => [v.name, v] as const))('still drifts: %s', (_name, vector) => {
    const once = mergeOperatorEnv(vector.input, vector.env);
    expect(mergeOperatorEnv(once, vector.env)).not.toBe(once);
  });
});
