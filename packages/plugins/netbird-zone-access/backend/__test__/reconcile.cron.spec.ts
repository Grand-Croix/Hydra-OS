import type { PluginRedisClient } from '@hydrahost/plugin-sdk';
import { ConflictException, Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ReconcileAllResult } from '../../schemas';
import { ReconcileAllRunner } from '../reconcile-all.runner';
import { ReconcileCron } from '../reconcile.cron';

const EMPTY_PASS: ReconcileAllResult = {
  mode: 'apply',
  results: [],
  errors: [],
  deferredZoneIds: [],
  stuckZoneIds: [],
  unknownZoneIds: [],
};

function redisOver(store: Map<string, string>): PluginRedisClient {
  return {
    get: async (key) => store.get(key) ?? null,
    set: async (key, value) => {
      store.set(key, value);
    },
    setIfAbsent: async (key, value) => {
      if (store.has(key)) return false;
      store.set(key, value);
      return true;
    },
    del: async (key) => {
      store.delete(key);
    },
    extendIfValue: async (key, value) => store.get(key) === value,
    deleteIfValue: async (key, value) => {
      if (store.get(key) !== value) return false;
      store.delete(key);
      return true;
    },
    expire: async (key) => store.has(key),
  };
}

function replica(
  store: Map<string, string>,
  reconcileAll: () => Promise<ReconcileAllResult>,
  cleanup: () => Promise<void>,
) {
  const redis = redisOver(store);
  const runner = new ReconcileAllRunner({ reconcileAll }, redis);
  return { cron: new ReconcileCron(runner, { cleanup }, redis), runner };
}

function twoReplicas() {
  const store = new Map<string, string>();
  const reconcileAll = vi.fn(async () => EMPTY_PASS);
  const cleanup = vi.fn(async () => undefined);
  const first = replica(store, reconcileAll, cleanup).cron;
  const second = replica(store, reconcileAll, cleanup).cron;
  return { store, reconcileAll, cleanup, first, second };
}

function heldRun() {
  let finish: (result: ReconcileAllResult) => void = () => undefined;
  const reconcileAll = vi.fn(
    () =>
      new Promise<ReconcileAllResult>((resolve) => {
        finish = resolve;
      }),
  );
  return { reconcileAll, finish: () => finish(EMPTY_PASS) };
}

describe('ReconcileCron on two hub replicas', () => {
  afterEach(() => vi.restoreAllMocks());

  it('runs reconcile-all once per tick when the second replica ticks after the first run ends', async () => {
    const { reconcileAll, first, second } = twoReplicas();

    await first.reconcileAll();
    await second.reconcileAll();

    expect(reconcileAll).toHaveBeenCalledTimes(1);
  });

  it('runs grant cleanup once per tick when the second replica ticks after the first run ends', async () => {
    const { cleanup, first, second } = twoReplicas();

    await first.cleanupGrants();
    await second.cleanupGrants();

    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('runs again on the next tick after the key expires', async () => {
    const { store, reconcileAll, cleanup, first } = twoReplicas();

    await first.reconcileAll();
    await first.cleanupGrants();
    store.clear();
    await first.reconcileAll();
    await first.cleanupGrants();

    expect(reconcileAll).toHaveBeenCalledTimes(2);
    expect(cleanup).toHaveBeenCalledTimes(2);
  });

  it('holds each tick key for a ttl below its cron interval and the run lock for an hour', async () => {
    const redis = redisOver(new Map());
    const setIfAbsent = vi.spyOn(redis, 'setIfAbsent');
    const runner = new ReconcileAllRunner({ reconcileAll: vi.fn(async () => EMPTY_PASS) }, redis);
    const cron = new ReconcileCron(runner, { cleanup: vi.fn(async () => undefined) }, redis);

    await cron.reconcileAll();
    await cron.cleanupGrants();

    expect(setIfAbsent.mock.calls).toEqual([
      ['cron-lock:netbird-reconcile-all', '1', 79_200],
      ['run-lock:netbird-reconcile-all', expect.any(String), 3_600],
      ['cron-lock:netbird-grant-cleanup', '1', 540],
    ]);
  });

  it('skips the run and logs when the key cannot be taken', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const reconcileAll = vi.fn(async () => EMPTY_PASS);
    const redis: PluginRedisClient = {
      ...redisOver(new Map()),
      setIfAbsent: async () => {
        throw new Error('redis unreachable');
      },
    };
    const cron = new ReconcileCron(
      new ReconcileAllRunner({ reconcileAll }, redis),
      { cleanup: vi.fn(async () => undefined) },
      redis,
    );

    await expect(cron.reconcileAll()).resolves.toBeUndefined();

    expect(reconcileAll).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith('NetBird reconcile-all failed: redis unreachable');
  });

  it('stays fail-soft and logs when the run throws', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const reconcileAll = vi.fn(async (): Promise<ReconcileAllResult> => {
      throw new Error('netbird unreachable');
    });
    const { cron } = replica(new Map(), reconcileAll, vi.fn(async () => undefined));

    await expect(cron.reconcileAll()).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledWith('NetBird reconcile-all failed: netbird unreachable');
  });
});

describe('the nightly pass', () => {
  afterEach(() => vi.restoreAllMocks());

  it("runs at 02:17 UTC, away from brokkr-app's 00:00 run", () => {
    expect(Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', ReconcileCron.prototype.reconcileAll)).toEqual({
      name: 'netbird-reconcile-all',
      timeZone: 'UTC',
      cronTime: '17 2 * * *',
    });
  });

  it('logs one summary line, then each zone it failed on', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const zone = (zoneId: string, tornDown: boolean) => ({
      zoneId,
      createdKinds: [],
      updatedKinds: [],
      deletedKinds: [],
      tornDown,
    });
    const pass: ReconcileAllResult = {
      ...EMPTY_PASS,
      results: [zone('11111111-1111-4111-8111-111111111111', false), zone('44444444-4444-4444-8444-444444444444', true)],
      errors: [{ zoneId: '22222222-2222-4222-8222-222222222222', message: 'netbird 502' }],
      deferredZoneIds: ['55555555-5555-4555-8555-555555555555'],
    };
    const { cron } = replica(new Map(), vi.fn(async () => pass), vi.fn(async () => undefined));

    await cron.reconcileAll();

    expect(log).toHaveBeenCalledWith(
      'NetBird reconcile (apply): reconciled=1 tornDown=1 errors=1 deferred=1 stuck=0 unknown=0',
    );
    expect(warn).toHaveBeenCalledWith('NetBird reconcile zone 22222222-2222-4222-8222-222222222222: netbird 502');
  });

  it('counts the writes a pass in plan mode would have made', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const pass: ReconcileAllResult = {
      ...EMPTY_PASS,
      mode: 'plan',
      results: [
        {
          zoneId: '11111111-1111-4111-8111-111111111111',
          createdKinds: ['router'],
          updatedKinds: ['zoneGroup'],
          deletedKinds: [],
          tornDown: false,
          plan: [
            { op: 'update', target: 'group', id: 'g-zone' },
            { op: 'create', target: 'router' },
          ],
        },
      ],
    };
    const { cron } = replica(new Map(), vi.fn(async () => pass), vi.fn(async () => undefined));

    await cron.reconcileAll();

    expect(log).toHaveBeenCalledWith(
      'NetBird reconcile (plan): reconciled=1 tornDown=0 errors=0 deferred=0 stuck=0 unknown=0 plannedWrites=2',
    );
  });
});

describe('the reconcile-all route and the cron', () => {
  afterEach(() => vi.restoreAllMocks());

  it('answers 409 to the route while the cron runs, and runs the route once the cron ends', async () => {
    const store = new Map<string, string>();
    const held = heldRun();
    const { cron, runner } = replica(store, held.reconcileAll, vi.fn(async () => undefined));

    const tick = cron.reconcileAll();
    await vi.waitFor(() => expect(held.reconcileAll).toHaveBeenCalledOnce());

    await expect(runner.reconcileAllRequested()).rejects.toThrow(ConflictException);
    expect(held.reconcileAll).toHaveBeenCalledOnce();

    held.finish();
    await tick;
    const after = runner.reconcileAllRequested();
    await vi.waitFor(() => expect(held.reconcileAll).toHaveBeenCalledTimes(2));
    held.finish();

    await expect(after).resolves.toEqual(EMPTY_PASS);
    expect(held.reconcileAll).toHaveBeenCalledTimes(2);
  });

  it('skips the cron tick and logs while a route run holds the lock', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const store = new Map<string, string>();
    const held = heldRun();
    const routeReplica = replica(store, held.reconcileAll, vi.fn(async () => undefined));
    const cronReplica = replica(store, held.reconcileAll, vi.fn(async () => undefined));

    const route = routeReplica.runner.reconcileAllRequested();
    await vi.waitFor(() => expect(held.reconcileAll).toHaveBeenCalledOnce());
    await cronReplica.cron.reconcileAll();

    expect(held.reconcileAll).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(
      'NetBird reconcile-all skipped: a reconcile of every zone is already running',
    );

    held.finish();
    await expect(route).resolves.toEqual(EMPTY_PASS);
  });

  it('releases the lock when the run throws', async () => {
    const store = new Map<string, string>();
    const reconcileAll = vi
      .fn<() => Promise<ReconcileAllResult>>()
      .mockRejectedValueOnce(new Error('netbird unreachable'))
      .mockResolvedValueOnce(EMPTY_PASS);
    const { runner } = replica(store, reconcileAll, vi.fn(async () => undefined));

    await expect(runner.reconcileAllRequested()).rejects.toThrow('netbird unreachable');
    await expect(runner.reconcileAllRequested()).resolves.toEqual(EMPTY_PASS);
    expect(store.size).toBe(0);
  });

  it('never deletes a lock another run took after its own expired', async () => {
    const store = new Map<string, string>();
    const held = heldRun();
    const { runner } = replica(store, held.reconcileAll, vi.fn(async () => undefined));

    const run = runner.runExclusive();
    await vi.waitFor(() => expect(held.reconcileAll).toHaveBeenCalledOnce());
    store.set('run-lock:netbird-reconcile-all', 'another-run');
    held.finish();
    await run;

    expect(store.get('run-lock:netbird-reconcile-all')).toBe('another-run');
  });
});
