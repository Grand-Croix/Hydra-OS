import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../__test__/load-corpus.js';
import { buildResolved } from '../serial-port-helpers.js';
import {
  activeCandidates,
  AGENT_COLLECT_TIMEOUT_S,
  AGENT_SETTLE_MS,
  emptyResult,
  OVERALL_GRACE_S,
  overallGuard,
  PER_PORT_WRITE_BUDGET_S,
  PROBE_SOL_WARMUP_S,
  SOL_GRACE_S,
  solProbeTimeout,
  WRITE_BASE_OVERHEAD_S,
  writeTimeout,
} from '../serial-port-probe.service.js';

interface BuildResolvedVector {
  name: string;
  notes: string;
  detected_ports: Record<string, unknown>;
  matched_port: string | null;
  sol_baud: unknown;
  expected: Record<string, unknown>;
}

interface WriteTimeoutVector {
  name: string;
  notes: string;
  num_candidates: number;
  expected: number;
}

interface SolProbeTimeoutVector {
  name: string;
  notes: string;
  write_timeout_s: number;
  expected: number;
}

interface OverallGuardVector {
  name: string;
  notes: string;
  num_candidates: number;
  write_timeout_s: number;
  sol_probe_timeout_s: number;
  expected_overall_guard_s: number;
}

interface EmptyResultVector {
  name: string;
  notes: string;
  error: string;
  candidates_arg: string[] | null;
  expected: Record<string, unknown>;
}

interface ActiveCandidatesVector {
  name: string;
  notes: string;
  detected_ports: Record<string, unknown>;
  expected: string[];
}

interface SerialPortProbeHelpersCorpus {
  version: string;
  constants: Record<string, number>;
  vector_counts: Record<string, number>;
  build_resolved_vectors: BuildResolvedVector[];
  write_timeout_vectors: WriteTimeoutVector[];
  sol_probe_timeout_vectors: SolProbeTimeoutVector[];
  overall_guard_vectors: OverallGuardVector[];
  empty_result_vectors: EmptyResultVector[];
  active_candidates_vectors: ActiveCandidatesVector[];
}

const corpus = loadCorpus<SerialPortProbeHelpersCorpus>({
  name: 'serial-port-probe-helpers-v1',
  sha256: '7d7119037befdcdc76fded27f92544270414112b1b76af286513bc550ca8bdc0',
  minVectors: {
    build_resolved_vectors: 9,
    write_timeout_vectors: 11,
    sol_probe_timeout_vectors: 8,
    overall_guard_vectors: 4,
    empty_result_vectors: 5,
    active_candidates_vectors: 10,
  },
});

const liveConstants = {
  _AGENT_COLLECT_TIMEOUT_S: AGENT_COLLECT_TIMEOUT_S,
  _PROBE_SOL_WARMUP_S: PROBE_SOL_WARMUP_S,
  _AGENT_SETTLE_MS: AGENT_SETTLE_MS,
  _PER_PORT_WRITE_BUDGET_S: PER_PORT_WRITE_BUDGET_S,
  _WRITE_BASE_OVERHEAD_S: WRITE_BASE_OVERHEAD_S,
  _SOL_GRACE_S: SOL_GRACE_S,
  _OVERALL_GRACE_S: OVERALL_GRACE_S,
};

describe('serial-port-probe-helpers-v1 corpus — integrity', () => {
  it('declares a vector count that matches every section', () => {
    expect({
      build_resolved: corpus.build_resolved_vectors.length,
      write_timeout: corpus.write_timeout_vectors.length,
      sol_probe_timeout: corpus.sol_probe_timeout_vectors.length,
      overall_guard: corpus.overall_guard_vectors.length,
      empty_result: corpus.empty_result_vectors.length,
      active_candidates: corpus.active_candidates_vectors.length,
    }).toStrictEqual(corpus.vector_counts);
  });

  it('carries at least 40 vectors in total', () => {
    const total = Object.values(corpus.vector_counts).reduce((sum, count) => sum + count, 0);

    expect(total).toBeGreaterThanOrEqual(40);
  });
});

describe('serial-port-probe-helpers-v1 corpus — constants', () => {
  it('keeps the seven probe timing constants at their python values', () => {
    expect(liveConstants).toStrictEqual({
      _AGENT_COLLECT_TIMEOUT_S: 20,
      _PROBE_SOL_WARMUP_S: 2,
      _AGENT_SETTLE_MS: 1500,
      _PER_PORT_WRITE_BUDGET_S: 12,
      _WRITE_BASE_OVERHEAD_S: 6.5,
      _SOL_GRACE_S: 5,
      _OVERALL_GRACE_S: 10,
    });
  });

  it('matches the corpus constants snapshot', () => {
    expect(liveConstants).toStrictEqual(corpus.constants);
  });
});

describe('serial-port-probe-helpers-v1 corpus — buildResolved', () => {
  it.each(corpus.build_resolved_vectors.map((v) => [v.name, v] as const))('buildResolved: %s', (_name, vector) => {
    const actual = buildResolved({
      detectedPorts: vector.detected_ports,
      matchedPort: vector.matched_port,
      solBaud: vector.sol_baud,
    });

    expect(actual, vector.notes).toStrictEqual(vector.expected);
  });

  it('defaults the baud to 115200 for a resolved port when sol_baud is null or 0', () => {
    const detectedPorts = { ttyS0: { hardware_status: 'active' } };

    const withNull = buildResolved({ detectedPorts, matchedPort: 'ttyS0', solBaud: null });
    const withZero = buildResolved({ detectedPorts, matchedPort: 'ttyS0', solBaud: 0 });

    expect(withNull.port).toBe('ttyS0');
    expect(withNull.baud).toBe(115200);
    expect(withZero.port).toBe('ttyS0');
    expect(withZero.baud).toBe(115200);
  });

  it('never reports a baud for an unresolved port so nothing writes to an unconfirmed tty', () => {
    const out = buildResolved({ detectedPorts: {}, matchedPort: null, solBaud: 115200 });

    expect(out.port).toBeNull();
    expect(out.baud).toBeNull();
    expect(out.source).toBe('none');
    expect(out.confirmed).toBe(false);
  });
});

describe('serial-port-probe-helpers-v1 corpus — writeTimeout', () => {
  it.each(corpus.write_timeout_vectors.map((v) => [v.name, v] as const))('writeTimeout: %s', (_name, vector) => {
    expect(writeTimeout(vector.num_candidates), vector.notes).toBe(vector.expected);
  });

  it('budgets zero and negative candidate counts as one candidate', () => {
    const baseline = writeTimeout(1);

    expect(writeTimeout(0)).toBe(baseline);
    expect(writeTimeout(-1)).toBe(baseline);
    expect(writeTimeout(-100)).toBe(baseline);
  });
});

describe('serial-port-probe-helpers-v1 corpus — solProbeTimeout', () => {
  it.each(corpus.sol_probe_timeout_vectors.map((v) => [v.name, v] as const))('solProbeTimeout: %s', (_name, vector) => {
    expect(solProbeTimeout(vector.write_timeout_s), vector.notes).toBe(vector.expected);
  });
});

describe('serial-port-probe-helpers-v1 corpus — overallGuard', () => {
  it.each(corpus.overall_guard_vectors.map((v) => [v.name, v] as const))('overallGuard chain: %s', (_name, vector) => {
    const writeTimeoutS = writeTimeout(vector.num_candidates);
    const solProbeTimeoutS = solProbeTimeout(writeTimeoutS);

    expect(writeTimeoutS, vector.notes).toBe(vector.write_timeout_s);
    expect(solProbeTimeoutS, vector.notes).toBe(vector.sol_probe_timeout_s);
    expect(overallGuard(solProbeTimeoutS), vector.notes).toBe(vector.expected_overall_guard_s);
  });
});

describe('serial-port-probe-helpers-v1 corpus — emptyResult', () => {
  it.each(corpus.empty_result_vectors.map((v) => [v.name, v] as const))('emptyResult: %s', (_name, vector) => {
    const actual =
      vector.candidates_arg === null
        ? emptyResult(vector.error)
        : emptyResult(vector.error, { candidates: vector.candidates_arg });

    expect(actual, vector.notes).toStrictEqual(vector.expected);
  });
});

describe('serial-port-probe-helpers-v1 corpus — activeCandidates', () => {
  it.each(corpus.active_candidates_vectors.map((v) => [v.name, v] as const))(
    'activeCandidates: %s',
    (_name, vector) => {
      expect(activeCandidates(vector.detected_ports), vector.notes).toStrictEqual(vector.expected);
    },
  );

  it('keeps detected_ports insertion order so each token maps to the same port', () => {
    const detectedPorts = {
      ttyS9: { hardware_status: 'active' },
      ttyS0: { hardware_status: 'active' },
      ttyS5: { hardware_status: 'active' },
      ttyS1: { hardware_status: 'active' },
    };

    expect(activeCandidates(detectedPorts)).toStrictEqual(['ttyS9', 'ttyS0', 'ttyS5', 'ttyS1']);
  });
});
