import { PLUGIN_PRISMA_CLIENT, PLUGIN_REDIS_CLIENT, type PluginRedisClient } from '@hydrahost/plugin-sdk';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ZoneAclLedgerRepository } from '../zone-acl-ledger.repository';
import { ZoneAclProvisionerService } from '../zone-acl-provisioner.service';
import { ZoneAclReconciler } from '../zone-acl-reconciler.service';

function ledgerRow(zoneId: string, state: 'active' | 'torn_down') {
  return {
    zoneId,
    userId: 'u',
    roleId: 'r',
    ruleId: 'x',
    wrappedPassword: 'p',
    wrappedEncKey: 'k',
    state,
  };
}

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
  };
}

const target = { subscriptionId: 7, databaseId: 8 };

async function makeReconciler(opts: {
  zones: { id: string }[];
  ledger?: ReturnType<typeof ledgerRow>[];
  resolveTarget?: () => Promise<{ subscriptionId: number; databaseId: number }>;
  provisionZone?: (zoneId: string) => Promise<void>;
  deactivateZone?: (zoneId: string) => Promise<void>;
  redis?: PluginRedisClient;
}) {
  const db = { zone: { findMany: vi.fn().mockResolvedValue(opts.zones) } };
  const provisioner = {
    resolveTarget: vi.fn(opts.resolveTarget ?? (async () => target)),
    provisionZone: vi.fn(opts.provisionZone ?? (async () => undefined)),
    deactivateZone: vi.fn(opts.deactivateZone ?? (async () => undefined)),
  };
  const repository = { listAll: vi.fn().mockResolvedValue(opts.ledger ?? []) };

  const moduleRef = await Test.createTestingModule({
    providers: [
      ZoneAclReconciler,
      { provide: PLUGIN_PRISMA_CLIENT, useValue: db },
      { provide: ZoneAclProvisionerService, useValue: provisioner },
      { provide: ZoneAclLedgerRepository, useValue: repository },
      { provide: PLUGIN_REDIS_CLIENT, useValue: opts.redis ?? redisOver(new Map()) },
    ],
  }).compile();

  return { reconciler: moduleRef.get(ZoneAclReconciler), db, provisioner, repository };
}

describe('ZoneAclReconciler.reconcile', () => {
  beforeEach(() => vi.clearAllMocks());

  it('provisions every active zone and reports the newly created ids', async () => {
    const { reconciler, provisioner } = await makeReconciler({ zones: [{ id: 'zone-1' }, { id: 'zone-2' }] });

    const result = await reconciler.reconcile();

    expect(provisioner.provisionZone).toHaveBeenCalledWith('zone-1', target);
    expect(provisioner.provisionZone).toHaveBeenCalledWith('zone-2', target);
    expect(result.createdZoneIds).toEqual(['zone-1', 'zone-2']);
    expect(result.deactivatedZoneIds).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('deactivates active ledger rows whose zone is no longer active', async () => {
    const { reconciler, provisioner } = await makeReconciler({
      zones: [{ id: 'zone-1' }],
      ledger: [ledgerRow('zone-1', 'active'), ledgerRow('zone-gone', 'active')],
    });

    const result = await reconciler.reconcile();

    expect(provisioner.deactivateZone).toHaveBeenCalledExactlyOnceWith('zone-gone');
    expect(result.deactivatedZoneIds).toEqual(['zone-gone']);
  });

  it('does not deactivate ledger rows already torn down', async () => {
    const { reconciler, provisioner } = await makeReconciler({
      zones: [{ id: 'zone-1' }],
      ledger: [ledgerRow('zone-gone', 'torn_down')],
    });

    const result = await reconciler.reconcile();

    expect(provisioner.deactivateZone).not.toHaveBeenCalled();
    expect(result.deactivatedZoneIds).toEqual([]);
  });

  it('collects per-zone provisioner errors without aborting the loop', async () => {
    const { reconciler, provisioner } = await makeReconciler({
      zones: [{ id: 'zone-1' }, { id: 'zone-2' }, { id: 'zone-3' }],
      provisionZone: async (zoneId) => {
        if (zoneId === 'zone-2') throw new Error('rediscloud unreachable');
      },
    });

    const result = await reconciler.reconcile();

    expect(provisioner.provisionZone).toHaveBeenCalledTimes(3);
    expect(result.createdZoneIds).toEqual(['zone-1', 'zone-3']);
    expect(result.errors).toEqual([{ zoneId: 'zone-2', message: 'rediscloud unreachable' }]);
  });

  it('provisions only zones without an active ledger row, resolving the target once per run', async () => {
    const { reconciler, provisioner } = await makeReconciler({
      zones: [{ id: 'zone-1' }, { id: 'zone-2' }, { id: 'zone-3' }],
      ledger: [ledgerRow('zone-1', 'active')],
    });

    const result = await reconciler.reconcile();

    expect(provisioner.resolveTarget).toHaveBeenCalledTimes(1);
    expect(provisioner.provisionZone).toHaveBeenCalledTimes(2);
    expect(provisioner.provisionZone).toHaveBeenCalledWith('zone-2', target);
    expect(provisioner.provisionZone).toHaveBeenCalledWith('zone-3', target);
    expect(result.createdZoneIds).toEqual(['zone-2', 'zone-3']);
    expect(provisioner.deactivateZone).not.toHaveBeenCalled();
  });

  it('skips target resolution when every zone already has an active ledger row', async () => {
    const { reconciler, provisioner } = await makeReconciler({
      zones: [{ id: 'zone-1' }],
      ledger: [ledgerRow('zone-1', 'active')],
    });

    const result = await reconciler.reconcile();

    expect(provisioner.resolveTarget).not.toHaveBeenCalled();
    expect(provisioner.provisionZone).not.toHaveBeenCalled();
    expect(result).toEqual({ createdZoneIds: [], deactivatedZoneIds: [], errors: [] });
  });

  it('reports every pending zone as errored and provisions nothing when target resolution fails', async () => {
    const { reconciler, provisioner } = await makeReconciler({
      zones: [{ id: 'zone-1' }, { id: 'zone-2' }, { id: 'zone-3' }],
      ledger: [ledgerRow('zone-1', 'active'), ledgerRow('zone-gone', 'active')],
      resolveTarget: async () => {
        throw new Error('RedisCloud subscription not found');
      },
    });

    const result = await reconciler.reconcile();

    expect(provisioner.resolveTarget).toHaveBeenCalledTimes(1);
    expect(provisioner.provisionZone).not.toHaveBeenCalled();
    expect(result.createdZoneIds).toEqual([]);
    expect(result.errors).toEqual([
      { zoneId: 'zone-2', message: 'RedisCloud subscription not found' },
      { zoneId: 'zone-3', message: 'RedisCloud subscription not found' },
    ]);
    expect(result.deactivatedZoneIds).toEqual(['zone-gone']);
  });
});

describe('ZoneAclReconciler.scheduledReconcile', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('swallows reconcile failures so the cron stays fail-soft', async () => {
    const { reconciler, db } = await makeReconciler({ zones: [] });
    db.zone.findMany.mockRejectedValueOnce(new Error('db down'));

    await expect(reconciler.scheduledReconcile()).resolves.toBeUndefined();
  });

  it('reconciles once per tick when the second replica ticks after the first run ends', async () => {
    const store = new Map<string, string>();
    const first = await makeReconciler({ zones: [{ id: 'zone-1' }], redis: redisOver(store) });
    const second = await makeReconciler({ zones: [{ id: 'zone-1' }], redis: redisOver(store) });

    await first.reconciler.scheduledReconcile();
    await second.reconciler.scheduledReconcile();

    expect(first.provisioner.provisionZone).toHaveBeenCalledTimes(1);
    expect(second.provisioner.provisionZone).not.toHaveBeenCalled();
  });

  it('reconciles again on the next tick after the key expires', async () => {
    const store = new Map<string, string>();
    const { reconciler, provisioner } = await makeReconciler({ zones: [{ id: 'zone-1' }], redis: redisOver(store) });

    await reconciler.scheduledReconcile();
    store.clear();
    await reconciler.scheduledReconcile();

    expect(provisioner.provisionZone).toHaveBeenCalledTimes(2);
  });

  it('holds the key for 22 hours, below even a daylight-saving day', async () => {
    const redis = redisOver(new Map());
    const setIfAbsent = vi.spyOn(redis, 'setIfAbsent');
    const { reconciler } = await makeReconciler({ zones: [], redis });

    await reconciler.scheduledReconcile();

    expect(setIfAbsent).toHaveBeenCalledExactlyOnceWith('cron-lock:zone-acl-reconcile', '1', 79_200);
  });

  it('skips the reconcile and logs when the key cannot be taken', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const redis: PluginRedisClient = {
      ...redisOver(new Map()),
      setIfAbsent: async () => {
        throw new Error('redis unreachable');
      },
    };
    const { reconciler, db } = await makeReconciler({ zones: [{ id: 'zone-1' }], redis });

    await expect(reconciler.scheduledReconcile()).resolves.toBeUndefined();

    expect(db.zone.findMany).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith('RedisCloud zone-ACL scheduled reconcile failed: redis unreachable');
  });
});
