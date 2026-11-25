// Proves provision-ipxe-custom returns only once the bridge saga settles and end-rental rides out a hub 409.
// The hub, the hub DB and the bridge Redis are fakes; discovery readiness and the plan snapshot are mocked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getPlanSnapshot } from '../spoke-ha';
import { getStep } from './steps';

vi.mock('../helpers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../helpers')>()),
  buildProvisionPayload: vi.fn(async (_hubDb: unknown, _deviceId: string, opts: object) => ({ ...opts })),
}));

vi.mock('../lifecycle-helpers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lifecycle-helpers')>()),
  awaitDiscoveryReady: vi.fn(async () => undefined),
}));

vi.mock('../spoke-ha', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../spoke-ha')>()),
  getPlanSnapshot: vi.fn(),
}));

const URL = 'https://boot.hydrahost.com/rescue.ipxe';
const VM_ONLY = { vm: true, baremetal: false };

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(getPlanSnapshot).mockReset();
});

function ipxeCtx() {
  return {
    fleet: { planes: VM_ONLY },
    deviceId: 'dev-1',
    dataIp: '10.0.0.1',
    scratch: {},
    hubAdmin: {
      provision: vi.fn(async (_id: string, payload: { deploymentName?: string }) => ({
        status: payload.deploymentName === 'e2e-ipxe' ? 200 : 400,
        body: {},
      })),
    },
    hubDb: { getServerState: vi.fn(async () => ({ lifecycleStatus: 'PROVISIONING' })) },
    bridgeRedis: {
      getDeviceRecord: vi.fn(async () => ({ status: 'PROVISIONING', last_job_id: 'job-1' })),
      getIpxeUrl: vi.fn(async () => URL),
    },
  };
}

describe('provision-ipxe-custom settle', () => {
  it('returns only after the bridge saga plan is complete', async () => {
    vi.mocked(getPlanSnapshot)
      .mockResolvedValueOnce({ status: 'running', steps: [] })
      .mockResolvedValueOnce({ status: 'running', steps: [] })
      .mockResolvedValue({ status: 'complete', steps: [] });
    let settled = false;
    const run = getStep('provision-ipxe-custom')
      .exec(ipxeCtx() as never, undefined)
      .then(() => {
        settled = true;
      });

    await vi.advanceTimersByTimeAsync(20_000);
    expect(settled).toBe(false);

    await vi.runAllTimersAsync();
    await run;
    expect(getPlanSnapshot).toHaveBeenCalledWith('job-1');
    expect(getPlanSnapshot).toHaveBeenCalledTimes(3);
  });

  it('fails naming the saga error when the plan ends failed', async () => {
    vi.mocked(getPlanSnapshot).mockResolvedValue({ status: 'failed', error: 'wipe_disks blew up', steps: [] });
    const run = getStep('provision-ipxe-custom').exec(ipxeCtx() as never, undefined);
    const assertion = expect(run).rejects.toThrow(/saga ended failed.*wipe_disks blew up/s);
    await vi.runAllTimersAsync();
    await assertion;
  });

  it('fails naming the last status when the plan never settles', async () => {
    vi.mocked(getPlanSnapshot).mockResolvedValue({ status: 'running', steps: [] });
    const run = getStep('provision-ipxe-custom').exec(ipxeCtx() as never, undefined);
    const assertion = expect(run).rejects.toThrow(/did not settle within 900s.*running/s);
    await vi.runAllTimersAsync();
    await assertion;
  });
});

function endRentalCtx(endRental: () => Promise<{ status: number; body: unknown }>) {
  const states = ['DEPROVISIONING', 'INVENTORY'];
  return {
    deviceId: 'dev-1',
    hubAdmin: { endRental: vi.fn(endRental) },
    hubDb: {
      getActiveDeploymentId: vi.fn(async () => 'dep-1'),
      getServerState: vi.fn(async () => ({ lifecycleStatus: states.shift() ?? 'INVENTORY' })),
    },
  };
}

describe('end-rental against a device still in a transition', () => {
  it('retries a 409 until the hub accepts the end-rental', async () => {
    const answers = [
      { status: 409, body: { message: 'A previous provision is still running on this server.' } },
      { status: 409, body: { message: 'A previous provision is still running on this server.' } },
      { status: 200, body: { jobId: 'job-2' } },
    ];
    const ctx = endRentalCtx(async () => answers.shift() ?? { status: 500, body: {} });
    const run = getStep('end-rental').exec(ctx as never, undefined);
    await vi.runAllTimersAsync();
    await run;
    expect(ctx.hubAdmin.endRental).toHaveBeenCalledTimes(3);
  });

  it('fails with the hub refusal once the retry budget is spent', async () => {
    const ctx = endRentalCtx(async () => ({ status: 409, body: { message: 'still running' } }));
    const run = getStep('end-rental').exec(ctx as never, undefined);
    const assertion = expect(run).rejects.toThrow(/still refused with 409 after 900s.*still running/s);
    await vi.runAllTimersAsync();
    await assertion;
    expect(ctx.hubAdmin.endRental.mock.calls.length).toBeGreaterThan(1);
  });

  it('does not retry a refusal that is not a 409', async () => {
    const ctx = endRentalCtx(async () => ({ status: 404, body: { message: 'no deployment' } }));
    const run = getStep('end-rental').exec(ctx as never, undefined);
    const assertion = expect(run).rejects.toThrow(/end-rental rejected.*no deployment/s);
    await vi.runAllTimersAsync();
    await assertion;
    expect(ctx.hubAdmin.endRental).toHaveBeenCalledTimes(1);
  });
});
