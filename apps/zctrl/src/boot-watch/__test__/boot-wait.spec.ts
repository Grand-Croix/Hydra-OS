import { BOOT_CODE } from '@repo/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { formatLiveCause, type LiveCause } from '../../hydraos-live/hydraos-live-readiness.service';
import { ShutdownRequested } from '../../common/async/shutdown-signal';
import { clearZoneCrypto, installZoneCrypto } from '../../oob/steps/__test__/sealed-bmc.testutil';
import { makePlan } from '../../saga-framework/__test__/saga-harness';
import { PlanCancelled } from '../../saga-framework/saga-runner.service';
import { JobStatus } from '../../saga-framework/state.types';
import {
  adviseBootWait,
  BOOT_WAIT_OUTCOMES,
  bootExpectedSinceMs,
  BootWaitFailed,
  chainedBootMac,
  identityClaimed,
  runBootWait,
  skipUnlessNetworkBooting,
  type BootWaitOutcome,
} from '../boot-wait';

import {
  BMC_IP,
  CLAIMING_DEVICE_ID,
  MAC,
  makeCtx,
  makeWait,
  POWERED_ON_AT_MS,
  SYSTEM_UUID,
} from './boot-watch.testutil';

beforeEach(installZoneCrypto);
afterEach(clearZoneCrypto);

describe('BOOT_WAIT_OUTCOMES', () => {
  it('names each outcome once, from the decided pxe refusals to the live contact that never came', () => {
    expect(new Set(BOOT_WAIT_OUTCOMES).size).toBe(BOOT_WAIT_OUTCOMES.length);
    expect(BOOT_WAIT_OUTCOMES).toContain('pxe_refused');
    expect(BOOT_WAIT_OUTCOMES).toContain('identity_claimed');
    expect(BOOT_WAIT_OUTCOMES).toContain('live_no_contact');
  });
});

describe('skipUnlessNetworkBooting', () => {
  it('skips when Hydra OS Live already answered', () => {
    expect(skipUnlessNetworkBooting(makeCtx({ stepResults: { brokkr_live_check: { ready: true } } }))).toEqual({
      skipped: true,
      reason: 'Hydra OS Live already running',
    });
  });

  it('skips when the saga boots from something other than pxe', () => {
    const ctx = makeCtx({ payload: { boot_device: 'disk' } });

    expect(skipUnlessNetworkBooting(ctx)).toEqual({
      skipped: true,
      reason: 'Device is not network booting (boot_device=disk)',
    });
  });

  it('runs for a pxe boot with no readiness check, as enrich has none', () => {
    expect(skipUnlessNetworkBooting(makeCtx({ stepResults: {} }))).toBeNull();
  });
});

describe('bootExpectedSinceMs', () => {
  it('reads the verified power-on time from either power step name', async () => {
    const { deps } = makeWait();

    expect(await bootExpectedSinceMs(makeCtx(), deps)).toBe(POWERED_ON_AT_MS);
    expect(
      await bootExpectedSinceMs(
        makeCtx({ stepResults: { live_reboot_verify_power_on: { verified: true, powered_on_at_ms: 42 } } }),
        deps,
      ),
    ).toBe(42);
  });

  it('prefers the power-on command stamp over the verified power-off and the verified power-on', async () => {
    const { deps } = makeWait();
    const ctx = makeCtx({
      stepResults: {
        verify_power_off: { verified: true, powered_off_at_ms: POWERED_ON_AT_MS - 30_000 },
        power_on: { power_state: 'on', powered_on_at_ms: POWERED_ON_AT_MS - 10_000 },
        verify_power_on: { verified: true, powered_on_at_ms: POWERED_ON_AT_MS },
      },
    });

    expect(await bootExpectedSinceMs(ctx, deps)).toBe(POWERED_ON_AT_MS - 10_000);
    expect(
      await bootExpectedSinceMs(
        makeCtx({ stepResults: { live_reboot_power_on: { power_state: 'on', powered_on_at_ms: 7 } } }),
        deps,
      ),
    ).toBe(7);
  });

  it('falls back to the verified power-off stamp when the power-on command found the machine already on', async () => {
    const { deps } = makeWait();
    const ctx = makeCtx({
      stepResults: {
        verify_power_off: { verified: true, powered_off_at_ms: POWERED_ON_AT_MS - 30_000 },
        power_on: { power_state: 'on', already_on: true },
        verify_power_on: { verified: true, powered_on_at_ms: POWERED_ON_AT_MS },
      },
    });

    expect(await bootExpectedSinceMs(ctx, deps)).toBe(POWERED_ON_AT_MS - 30_000);
    expect(
      await bootExpectedSinceMs(
        makeCtx({ stepResults: { live_reboot_verify_power_off: { verified: true, powered_off_at_ms: 9 } } }),
        deps,
      ),
    ).toBe(9);
  });

  it('takes the newest stamp when both the live-reboot and the plain step of one class recorded one', async () => {
    const { deps } = makeWait();

    expect(
      await bootExpectedSinceMs(
        makeCtx({
          stepResults: {
            live_reboot_power_on: { power_state: 'on', powered_on_at_ms: 100 },
            power_on: { power_state: 'on', powered_on_at_ms: 200 },
          },
        }),
        deps,
      ),
    ).toBe(200);
    expect(
      await bootExpectedSinceMs(
        makeCtx({
          stepResults: {
            live_reboot_verify_power_on: { verified: true, powered_on_at_ms: 300 },
            verify_power_on: { verified: true, powered_on_at_ms: 250 },
          },
        }),
        deps,
      ),
    ).toBe(300);
  });

  it('falls back to the plan start when no power step recorded one', async () => {
    const wait = makeWait();
    wait.plan.current = makePlan([], { plan_id: 'plan-1', status: JobStatus.RUNNING, started_at: 1_700_000_100 });

    expect(await bootExpectedSinceMs(makeCtx({ stepResults: {} }), wait.deps)).toBe(1_700_000_100_000);
  });
});

describe('chainedBootMac', () => {
  it('takes the mac of a fetched chain', () => {
    const fetched = {
      chained: true,
      mac: MAC,
      at_ms: POWERED_ON_AT_MS,
      pending: true,
      kernel_network: 'dhcp',
      flavor: 'light',
    };

    expect(chainedBootMac(makeCtx({ stepResults: { wait_for_ipxe_chain: fetched } }))).toBe(MAC);
  });

  it('returns null for a skip or a malformed result', () => {
    const results: unknown[] = [
      undefined,
      { skipped: true, reason: 'Hydra OS Live already running' },
      { chained: false, mac: MAC },
      { chained: true, mac: '' },
      { chained: true },
      'aa:bb:cc:dd:ee:01',
    ];

    for (const result of results) {
      expect(chainedBootMac(makeCtx({ stepResults: { wait_for_ipxe_chain: result } }))).toBeNull();
    }
  });
});

describe('runBootWait', () => {
  it('publishes the deadline once at start and polls until done', async () => {
    const wait = makeWait();
    const publishDeadline = vi.fn(async () => {});
    const ctx = makeCtx({ publishDeadline });
    const start = wait.now();
    let polls = 0;

    const value = await runBootWait(wait.deps, {
      ctx,
      budgetMs: 60_000,
      waitingFor: 'a thing',
      poll: async () => (++polls === 3 ? { done: true, value: 'ok' } : { done: false }),
      onDeadline: async () => 'late',
    });

    expect(value).toBe('ok');
    expect(publishDeadline).toHaveBeenCalledTimes(1);
    expect(publishDeadline).toHaveBeenCalledWith({ deadline_at_ms: start + 60_000, budget_ms: 60_000 });
    expect(wait.sleeps).toEqual([1_000, 1_000]);
  });

  it('hands the deadline handler the wall clock once the budget is spent', async () => {
    const wait = makeWait();
    const start = wait.now();

    const value = await runBootWait(wait.deps, {
      ctx: makeCtx(),
      budgetMs: 3_500,
      waitingFor: 'a thing',
      poll: async () => ({ done: false }),
      onDeadline: async (nowMs) => nowMs,
    });

    expect(value).toBe(start + 3_500);
    expect(wait.sleeps).toEqual([1_000, 1_000, 1_000, 500]);
  });

  it('ends within one interval as PlanCancelled once the hub cancels the plan', async () => {
    const wait = makeWait({}, (count) => {
      if (count === 2 && wait.plan.current) wait.plan.current = { ...wait.plan.current, status: JobStatus.CANCELLED };
    });

    await expect(
      runBootWait(wait.deps, {
        ctx: makeCtx(),
        budgetMs: 60_000,
        waitingFor: 'a thing',
        poll: async () => ({ done: false }),
        onDeadline: async () => 'late',
      }),
    ).rejects.toBeInstanceOf(PlanCancelled);
    expect(wait.sleeps).toHaveLength(2);
  });

  it('treats a vanished plan as cancelled and a plan read failure as a blip', async () => {
    const wait = makeWait();
    let reads = 0;
    wait.deps.plans = () => ({
      getPlan: async () => {
        reads += 1;
        if (reads === 1) throw new Error('redis away');
        return null;
      },
    });

    await expect(
      runBootWait(wait.deps, {
        ctx: makeCtx(),
        budgetMs: 60_000,
        waitingFor: 'a thing',
        poll: async () => ({ done: false }),
        onDeadline: async () => 'late',
      }),
    ).rejects.toThrow(/no longer exists/);
    expect(wait.logger.warning).toHaveBeenCalledWith(expect.stringContaining('redis away'), { jobId: 'job-1' });
    expect(wait.sleeps).toHaveLength(1);
  });

  it('logs a failed deadline publish and keeps waiting', async () => {
    const wait = makeWait();
    const ctx = makeCtx({
      publishDeadline: async () => {
        throw new Error('hub unreachable');
      },
    });

    const value = await runBootWait(wait.deps, {
      ctx,
      budgetMs: 1_000,
      waitingFor: 'a thing',
      poll: async () => ({ done: false }),
      onDeadline: async () => 'late',
    });

    expect(value).toBe('late');
    expect(wait.logger.warning).toHaveBeenCalledWith(expect.stringContaining('hub unreachable'), { jobId: 'job-1' });
  });
});

describe('adviseBootWait', () => {
  const SILENT: LiveCause = {
    code: 'PXE-111',
    stage: 'chain',
    detail: `No PXE request from ${MAC} has reached the zone controller.`,
  };
  const DECIDED: ReadonlyArray<[BootWaitOutcome, LiveCause, Record<string, unknown>]> = [
    [
      'machine_powered_off',
      { code: 'PXE-111', stage: 'chain', detail: `the BMC at ${BMC_IP} reports the machine powered off` },
      { heard: false, power_state: 'off' },
    ],
    [
      'pxe_nak',
      { code: 'PXE-115', stage: 'chain', detail: `the DHCP server sent ${MAC} a NAK` },
      { heard: true, mac: MAC, at_ms: POWERED_ON_AT_MS + 5_000, decision: 'nak', mode: 'AUTHORITATIVE' },
    ],
  ];

  it('passes a confirmed boot through unchanged without a warning', async () => {
    const wait = makeWait();
    const attachWarning = vi.fn();
    const heard = { heard: true, mac: MAC, at_ms: POWERED_ON_AT_MS + 5_000, outcome: 'offered', mode: 'PROXY' };

    const result = await adviseBootWait(makeCtx({ attachWarning }), wait.deps.logger, async () => heard);

    expect(result).toBe(heard);
    expect(attachWarning).not.toHaveBeenCalled();
    expect(wait.logger.warning).not.toHaveBeenCalled();
  });

  it('returns a pxe_silent deadline as an advisory step result, attaches its code and logs one warning', async () => {
    const wait = makeWait();
    const attachWarning = vi.fn();
    const message = `PXE-111 (chain): ${SILENT.detail}`;

    const result = await adviseBootWait(makeCtx({ attachWarning }), wait.deps.logger, async () => {
      throw new BootWaitFailed('pxe_silent', SILENT, { heard: false, macs: [MAC] });
    });

    expect(result).toEqual({ heard: false, macs: [MAC], outcome: 'pxe_silent', reason: SILENT, advisory: true });
    expect(attachWarning).toHaveBeenCalledWith({ code: 'PXE-111', message });
    expect(wait.logger.warning).toHaveBeenCalledTimes(1);
    expect(wait.logger.warning).toHaveBeenCalledWith(
      `wait_for_dhcp_offer ended without confirming the boot; wait_for_brokkr_live decides: ${message}`,
      { jobId: 'job-1' },
    );
  });

  it.each(DECIDED)('returns %s as an advisory step result too', async (outcome, reason, stepResult) => {
    const wait = makeWait();
    const attachWarning = vi.fn();

    const result = await adviseBootWait(makeCtx({ attachWarning }), wait.deps.logger, async () => {
      throw new BootWaitFailed(outcome, reason, stepResult);
    });

    expect(result).toEqual({ ...stepResult, outcome, reason, advisory: true });
    expect(attachWarning).toHaveBeenCalledWith({ code: reason.code, message: formatLiveCause(reason) });
    expect(wait.logger.warning).toHaveBeenCalledTimes(1);
  });

  it('rethrows identity_claimed without a warning', async () => {
    const wait = makeWait();
    const attachWarning = vi.fn();
    const claimed = identityClaimed(CLAIMING_DEVICE_ID, BMC_IP, SYSTEM_UUID, null, { heard: false });

    await expect(
      adviseBootWait(makeCtx({ attachWarning }), wait.deps.logger, async () => {
        throw claimed;
      }),
    ).rejects.toBe(claimed);
    expect(attachWarning).not.toHaveBeenCalled();
    expect(wait.logger.warning).not.toHaveBeenCalled();
  });

  it.each([
    ['a hub cancel', new PlanCancelled('plan plan-1 is cancelled')],
    ['a zone controller shutdown', new ShutdownRequested('wait_for_dhcp_offer aborted: zone controller shutting down')],
  ])('rethrows %s without a warning', async (_name, error) => {
    const wait = makeWait();
    const attachWarning = vi.fn();

    await expect(
      adviseBootWait(makeCtx({ attachWarning }), wait.deps.logger, async () => {
        throw error;
      }),
    ).rejects.toBe(error);
    expect(attachWarning).not.toHaveBeenCalled();
    expect(wait.logger.warning).not.toHaveBeenCalled();
  });

  it('rethrows once the saga released the step', async () => {
    const wait = makeWait();
    const controller = new AbortController();
    controller.abort();
    const released = new Error('wait_for_dhcp_offer aborted: the saga released this step');

    await expect(
      adviseBootWait(makeCtx({ signal: controller.signal }), wait.deps.logger, async () => {
        throw released;
      }),
    ).rejects.toBe(released);
    expect(wait.logger.warning).not.toHaveBeenCalled();
  });

  it('returns any other error that stopped the wait as an advisory unevaluated result with no outcome', async () => {
    const wait = makeWait();
    const attachWarning = vi.fn();
    const reason = {
      code: BOOT_CODE.unevaluated,
      stage: null,
      detail: 'the boot wait could not run (redis away)',
    };

    const result = await adviseBootWait(makeCtx({ attachWarning }), wait.deps.logger, async () => {
      throw new Error('redis away');
    });

    expect(result).toEqual({ advisory: true, outcome: null, reason });
    expect(attachWarning).toHaveBeenCalledWith({
      code: BOOT_CODE.unevaluated,
      message: 'PXE-107: the boot wait could not run (redis away)',
    });
    expect(wait.logger.warning).toHaveBeenCalledTimes(1);
  });
});
