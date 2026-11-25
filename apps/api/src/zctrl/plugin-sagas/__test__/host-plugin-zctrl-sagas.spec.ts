import type { PluginZoneControllerSagaResult } from '@hydrahost/plugin-sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HostPluginZctrlResults, HostPluginZctrlSagas } from '../host-plugin-zctrl-sagas';
import { PluginZctrlResultRouter } from '../plugin-zctrl-result-router';

const ZONE = '7d3c2f0e-0000-4000-8000-000000000001';

function fakeQueue() {
  return { enqueueSagaJobOrCoalesce: vi.fn().mockResolvedValue({ job: { id: 'job-1' }, coalesced: false }) };
}

describe('HostPluginZctrlSagas', () => {
  it('enqueues the namespaced saga with the zone as its subject, like network_scan', async () => {
    const queue = fakeQueue();
    const result = await new HostPluginZctrlSagas(queue, 'demo').enqueue({
      zoneId: ZONE,
      saga: 'echo',
      payload: { message: 'hi' },
    });

    expect(queue.enqueueSagaJobOrCoalesce).toHaveBeenCalledTimes(1);
    const [zoneId, sagaName, planId, payload, deviceId, opts] = queue.enqueueSagaJobOrCoalesce.mock.calls[0];
    expect(zoneId).toBe(ZONE);
    expect(sagaName).toBe('plugin:demo:echo');
    expect(planId).toMatch(/^demo-[0-9a-f-]{36}$/);
    expect(payload).toEqual({ message: 'hi' });
    expect(deviceId).toBe(ZONE);
    expect(opts.coalesceKey).toBe(`${ZONE}-plugin-demo-echo-${planId}`);
    expect(opts.coalesceKey).not.toContain(':');
    expect(result).toEqual({ sagaName: 'plugin:demo:echo', planId });
  });

  it('mints a fresh plan id per enqueue', async () => {
    const queue = fakeQueue();
    const sagas = new HostPluginZctrlSagas(queue, 'demo');

    await sagas.enqueue({ zoneId: ZONE, saga: 'echo', payload: {} });
    await sagas.enqueue({ zoneId: ZONE, saga: 'echo', payload: {} });

    const [first, second] = queue.enqueueSagaJobOrCoalesce.mock.calls.map((call) => call[2]);
    expect(first).not.toBe(second);
  });

  it('runs under the plan id the plugin chose, so the plugin can record it before the job exists', async () => {
    const queue = fakeQueue();

    const result = await new HostPluginZctrlSagas(queue, 'demo').enqueue({
      zoneId: ZONE,
      saga: 'echo',
      payload: {},
      planId: 'demo-chosen-1',
    });

    expect(queue.enqueueSagaJobOrCoalesce.mock.calls[0][2]).toBe('demo-chosen-1');
    expect(queue.enqueueSagaJobOrCoalesce.mock.calls[0][5].coalesceKey).toBe(`${ZONE}-plugin-demo-echo-demo-chosen-1`);
    expect(result.planId).toBe('demo-chosen-1');
  });

  it('carries lockKey to the zone controller as payload.lock_key', async () => {
    const queue = fakeQueue();
    await new HostPluginZctrlSagas(queue, 'demo').enqueue({
      zoneId: ZONE,
      saga: 'echo',
      payload: { message: 'hi' },
      lockKey: ZONE,
    });

    expect(queue.enqueueSagaJobOrCoalesce.mock.calls[0][3]).toEqual({ message: 'hi', lock_key: ZONE });
  });

  it('does not mutate the caller payload', async () => {
    const payload = { message: 'hi' };
    await new HostPluginZctrlSagas(fakeQueue(), 'demo').enqueue({
      zoneId: ZONE,
      saga: 'echo',
      payload,
      lockKey: ZONE,
    });

    expect(payload).toEqual({ message: 'hi' });
  });

  it.each([
    [{ saga: 'ECHO' }],
    [{ saga: 'plugin:other:x' }],
    [{ saga: 'echo-it' }],
    [{ lockKey: '' }],
    [{ planId: '' }],
    [{ planId: 'demo:with:colons' }],
  ])('refuses %j before touching the queue', async (overrides) => {
    const queue = fakeQueue();
    await expect(
      new HostPluginZctrlSagas(queue, 'demo').enqueue({
        zoneId: ZONE,
        saga: 'echo',
        payload: {},
        ...overrides,
      }),
    ).rejects.toThrow();
    expect(queue.enqueueSagaJobOrCoalesce).not.toHaveBeenCalled();
  });
});

describe('HostPluginZctrlResults', () => {
  let router: PluginZctrlResultRouter;

  beforeEach(() => {
    router = new PluginZctrlResultRouter();
  });

  it('registers the handler under the calling plugin namespace only', () => {
    const handler = vi.fn<(result: PluginZoneControllerSagaResult) => void>();
    new HostPluginZctrlResults(router, 'demo').onResult('echo', handler);

    expect(router.handlerFor('plugin:demo:echo')).toBe(handler);
    expect(router.handlerFor('plugin:other:echo')).toBeNull();
  });

  it('lets two plugins use the same local saga name', () => {
    const demo = vi.fn();
    const other = vi.fn();
    new HostPluginZctrlResults(router, 'demo').onResult('audit', demo);
    new HostPluginZctrlResults(router, 'other').onResult('audit', other);

    expect(router.handlerFor('plugin:demo:audit')).toBe(demo);
    expect(router.handlerFor('plugin:other:audit')).toBe(other);
  });

  it('refuses a second handler for the same saga', () => {
    const results = new HostPluginZctrlResults(router, 'demo');
    results.onResult('audit', vi.fn());

    expect(() => results.onResult('audit', vi.fn())).toThrow(/already registered/);
  });

  it('unsubscribes', () => {
    const unsubscribe = new HostPluginZctrlResults(router, 'demo').onResult('audit', vi.fn());
    unsubscribe();

    expect(router.handlerFor('plugin:demo:audit')).toBeNull();
  });

  it('refuses an invalid saga name', () => {
    expect(() => new HostPluginZctrlResults(router, 'demo').onResult('Audit', vi.fn())).toThrow();
  });
});
