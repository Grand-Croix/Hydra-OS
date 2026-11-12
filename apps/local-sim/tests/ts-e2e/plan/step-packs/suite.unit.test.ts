import type { ResolvedRun, ResolvedStep } from '@repo/local-lab-contract';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ScenarioEngine } from '../../scenario/engine';
import { freshState } from '../../scenario/state';
import { suiteRunStep } from './suite';

afterEach(() => {
  vi.unstubAllEnvs();
});

const runOf = (step: ResolvedStep): ResolvedRun => ({
  runId: 'r1',
  bundleId: 'unit',
  bundleVersion: '1.0.0',
  params: {},
  env: { os: 'linux', arch: 'x86_64', slot: 0 },
  anchors: {},
  target: { select: 'inventory', node: null },
  checks: [],
  steps: [step],
  cleanup: [],
});

describe('suite.run', () => {
  it('fails an expect-fail suite.run whose vitest cannot start, naming the spawn error', async () => {
    vi.stubEnv('SIM_VITEST_BIN', join(tmpdir(), 'no-such-vitest-binary'));
    const step: ResolvedStep = { id: 's', step: 'suite.run', with: { file: 'test-smoke.test.ts' }, expect: 'fail' };
    const engine = new ScenarioEngine(runOf(step), freshState(), {
      impls: { get: async () => suiteRunStep },
      clients: async () => Promise.reject(new Error('no clients in a unit test')),
      selectDevice: async () => null,
      resolveDataIp: async () => '10.0.0.1',
      emit: () => undefined,
      persist: () => undefined,
    });
    await expect(engine.runStep(step, 'steps')).rejects.toThrow(/ENOENT/);
  });
});
