import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../__test__/load-corpus.js';
import { classifyCollectorPartial } from '../agent.servicer';

type Outcome = ReturnType<typeof classifyCollectorPartial>;

interface CollectorVector {
  name: string;
  branch: string;
  input: { status: number; success_status: number; unit: string; data: string };
  expected: { outcome: Outcome };
}

interface CollectorPartialCorpus {
  version: string;
  constants: { unit_regex: string; unit_max_len: number };
  outcomes: string[];
  vectors: CollectorVector[];
}

const corpus = loadCorpus<CollectorPartialCorpus>({
  name: 'collector-partial-validate-v1',
  sha256: 'c56e6e251dade0e5d5c096e8b7b5c74b260b81ae8550cf44d868938995cf30b8',
  minVectors: { vectors: 99 },
});

const LOCKED_OUTCOMES: readonly Outcome[] = ['accept', 'skip_non_success', 'skip_empty', 'skip_bad_unit'];

describe('collector-partial-validate-v1 corpus shape', () => {
  it('corpus pins the Python unit regex and the TS classifier honours its 64-char ceiling', () => {
    expect(corpus.constants.unit_regex).toBe('^[a-z][a-z0-9_]{0,63}$');
    expect(corpus.constants.unit_max_len).toBe(64);
    expect(classifyCollectorPartial(1, 1, 'a'.repeat(64), 'x')).toBe('accept');
    expect(classifyCollectorPartial(1, 1, 'a'.repeat(65), 'x')).toBe('skip_bad_unit');
  });

  it('vector names are unique', () => {
    const names = corpus.vectors.map((v) => v.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('every vector has exactly status, success_status, unit, data with the right types and a locked outcome', () => {
    for (const v of corpus.vectors) {
      expect(typeof v.branch).toBe('string');
      expect(Object.keys(v.input).sort()).toEqual(['data', 'status', 'success_status', 'unit']);
      expect(Number.isInteger(v.input.status)).toBe(true);
      expect(Number.isInteger(v.input.success_status)).toBe(true);
      expect(typeof v.input.unit).toBe('string');
      expect(typeof v.input.data).toBe('string');
      expect(LOCKED_OUTCOMES).toContain(v.expected.outcome);
    }
  });

  it('corpus advertises exactly the four classifier outcomes', () => {
    expect([...corpus.outcomes].sort()).toEqual([...LOCKED_OUTCOMES].sort());
  });

  it('every outcome has at least one vector', () => {
    expect([...new Set(corpus.vectors.map((v) => v.expected.outcome))].sort()).toEqual([...LOCKED_OUTCOMES].sort());
  });

  it.each(['happy', 'non_success', 'empty', 'bad_unit', 'ordering', 'nested_data'])(
    'branch %s has at least one vector',
    (branch) => {
      expect(corpus.vectors.some((v) => v.branch === branch)).toBe(true);
    },
  );
});

describe('collector-partial-validate-v1 replay against classifyCollectorPartial', () => {
  it.each(corpus.vectors.map((v) => [v.name, v] as const))('%s', (_name, v) => {
    const { status, success_status, unit, data } = v.input;
    expect(classifyCollectorPartial(status, success_status, unit, data)).toBe(v.expected.outcome);
  });
});

describe('classifyCollectorPartial — gate precedence', () => {
  it.each([
    ['status mismatch shadows an empty unit', 2, 1, '', 'x', 'skip_non_success'],
    ['status mismatch shadows empty data', 2, 1, 'lsblk', '', 'skip_non_success'],
    ['status mismatch shadows a bad unit', 2, 1, 'UPPER', 'x', 'skip_non_success'],
    ['status mismatch shadows empty data and a bad unit together', 2, 1, 'UPPER', '', 'skip_non_success'],
    ['empty input shadows the unit regex for an empty unit', 1, 1, '', 'x', 'skip_empty'],
    ['empty input shadows a bad unit when data is empty', 1, 1, 'UPPER', '', 'skip_empty'],
  ] as const)('%s', (_name, status, successStatus, unit, data, outcome) => {
    expect(classifyCollectorPartial(status, successStatus, unit, data)).toBe(outcome);
  });
});

describe('classifyCollectorPartial — unit regex boundaries', () => {
  it.each([
    ['a single lowercase letter', 'a', 'accept'],
    ['exactly 64 chars', 'a' + 'x'.repeat(63), 'accept'],
    ['65 chars', 'a' + 'x'.repeat(64), 'skip_bad_unit'],
    ['a leading digit', '0lsblk', 'skip_bad_unit'],
    ['a leading underscore', '_lsblk', 'skip_bad_unit'],
    ['an uppercase first letter', 'Lsblk', 'skip_bad_unit'],
    ['an embedded hyphen', 'ls-blk', 'skip_bad_unit'],
    ['an embedded dot', 'ls.blk', 'skip_bad_unit'],
    ['an embedded NUL that would split a Redis hash field', 'ls\x00blk', 'skip_bad_unit'],
    ['a non-ASCII letter', 'café', 'skip_bad_unit'],
  ] as const)('classifies a unit with %s', (_name, unit, outcome) => {
    expect(classifyCollectorPartial(1, 1, unit, 'x')).toBe(outcome);
  });
});

describe('classifyCollectorPartial — caller-supplied success status', () => {
  it("compares against the caller's success status, not a fixed enum", () => {
    expect(classifyCollectorPartial(0, 0, 'lsblk', '{}')).toBe('accept');
    expect(classifyCollectorPartial(-1, -1, 'lsblk', '{}')).toBe('accept');
    expect(classifyCollectorPartial(1, 0, 'lsblk', '{}')).toBe('skip_non_success');
  });
});
