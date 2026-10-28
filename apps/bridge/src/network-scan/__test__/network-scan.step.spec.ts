import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SubnetScanOutput } from '../../bridge-network/network-scan.service';
import type { SagaContext } from '../../saga-framework/saga.types';
import { NetworkScanStep, type NetworkScanServiceLike } from '../steps/network-scan.step';

const NOW = 1_700_000_000_000;
const SUBNET = '10.0.0.0/24';
const BUDGET_MS = 120_000;
const SCAN_OUTPUT: Record<string, SubnetScanOutput> = {
  [SUBNET]: {
    errored: false,
    results: { '10.0.0.5': { mac: 'aa:bb:cc:dd:ee:ff', ipmi: true, redfish: false } },
  },
};
const ERRORED_OUTPUT: Record<string, SubnetScanOutput> = {
  [SUBNET]: {
    errored: true,
    results: {},
    error: `Host discovery timed out for ${SUBNET}`,
    reason: 'discovery_timeout',
  },
};

function makeStep(opts: { scanNetworks?: NetworkScanServiceLike['scanNetworks']; budgetMs?: number | null } = {}) {
  const defaultScan: NetworkScanServiceLike['scanNetworks'] = async () => SCAN_OUTPUT;
  const scanNetworks = vi.fn(opts.scanNetworks ?? defaultScan);
  const scanBudgetMs = vi.fn((_subnet: string) => (opts.budgetMs === undefined ? BUDGET_MS : opts.budgetMs));
  const factory = { create: vi.fn(async () => ({ scanNetworks, scanBudgetMs })) };
  return { step: new NetworkScanStep(factory), factory, scanNetworks, scanBudgetMs };
}

function makeCtx(overrides: Partial<SagaContext> = {}): SagaContext {
  return {
    planId: 'plan-1',
    stepName: 'network_scan',
    deviceId: null,
    payload: { subnet: SUBNET },
    jobId: 'job-1',
    attempt: 1,
    metadata: {},
    stepResults: {},
    ...overrides,
  };
}

describe('NetworkScanStep.execute', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('publishes the scan budget as a deadline once, before host discovery starts', async () => {
    const { step, scanNetworks, scanBudgetMs } = makeStep();
    const publishDeadline = vi.fn(async () => {});

    await step.execute(makeCtx({ publishDeadline }));

    expect(scanBudgetMs).toHaveBeenCalledWith(SUBNET);
    expect(publishDeadline).toHaveBeenCalledTimes(1);
    expect(publishDeadline).toHaveBeenCalledWith({ deadline_at_ms: NOW + BUDGET_MS, budget_ms: BUDGET_MS });
    expect(publishDeadline.mock.invocationCallOrder[0]).toBeLessThan(scanNetworks.mock.invocationCallOrder[0] ?? -1);
  });

  it('skips the deadline when the budget is null and still scans', async () => {
    const { step, scanNetworks } = makeStep({ budgetMs: null });
    const publishDeadline = vi.fn(async () => {});

    const result = await step.execute(makeCtx({ publishDeadline }));

    expect(publishDeadline).not.toHaveBeenCalled();
    expect(scanNetworks).toHaveBeenCalledWith([SUBNET]);
    expect(result.success).toBe(true);
  });

  it('skips the budget when the context has no publishDeadline', async () => {
    const { step, scanBudgetMs } = makeStep();

    const result = await step.execute(makeCtx());

    expect(scanBudgetMs).not.toHaveBeenCalled();
    expect(result.success).toBe(true);
  });

  it('logs a rejected publish and still runs the scan', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const { step, scanNetworks } = makeStep();
    const publishDeadline = vi.fn(async () => {
      throw new Error('results queue unavailable');
    });

    const result = await step.execute(makeCtx({ publishDeadline }));

    expect(scanNetworks).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ success: true, results: SCAN_OUTPUT });
    expect(error).toHaveBeenCalledWith(expect.stringContaining('results queue unavailable'));
  });

  it('keeps the result shape on a successful scan', async () => {
    const { step } = makeStep();

    const result = await step.execute(makeCtx({ publishDeadline: vi.fn(async () => {}) }));

    expect(result).toEqual({ success: true, subnets_scanned: 1, devices_discovered: 1, results: SCAN_OUTPUT });
  });

  it('passes an errored subnet through with its text and reason and counts no devices for it', async () => {
    const { step } = makeStep({ scanNetworks: async () => ERRORED_OUTPUT });

    const result = await step.execute(makeCtx());

    expect(result).toEqual({ success: true, subnets_scanned: 1, devices_discovered: 0, results: ERRORED_OUTPUT });
  });

  it('returns a failed result when the payload names a null subnet', async () => {
    const { step, factory } = makeStep();

    const result = await step.execute(makeCtx({ payload: { subnet: null } }));

    expect(result).toEqual({ success: false, error: 'No subnet provided' });
    expect(factory.create).not.toHaveBeenCalled();
  });

  it('returns a failed result when the payload names no subnet', async () => {
    const { step, factory } = makeStep();

    const result = await step.execute(makeCtx({ payload: {} }));

    expect(result).toEqual({ success: false, error: 'No subnet provided' });
    expect(factory.create).not.toHaveBeenCalled();
  });

  it('rethrows a scanNetworks rejection', async () => {
    const { step } = makeStep({
      scanNetworks: async () => {
        throw new Error('nmap exploded');
      },
    });

    await expect(step.execute(makeCtx())).rejects.toThrow('nmap exploded');
  });
});
