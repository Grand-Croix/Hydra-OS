import { PLUGIN_PRISMA_CLIENT } from '@hydrahost/plugin-sdk';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

async function makeReconciler(opts: {
  zones: { id: string }[];
  ledger?: ReturnType<typeof ledgerRow>[];
  provisionZone?: (zoneId: string) => Promise<void>;
  deactivateZone?: (zoneId: string) => Promise<void>;
}) {
  const db = { zone: { findMany: vi.fn().mockResolvedValue(opts.zones) } };
  const provisioner = {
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
    ],
  }).compile();

  return { reconciler: moduleRef.get(ZoneAclReconciler), db, provisioner, repository };
}

describe('ZoneAclReconciler.reconcile', () => {
  beforeEach(() => vi.clearAllMocks());

  it('provisions every active zone and reports the newly created ids', async () => {
    const { reconciler, provisioner } = await makeReconciler({ zones: [{ id: 'zone-1' }, { id: 'zone-2' }] });

    const result = await reconciler.reconcile();

    expect(provisioner.provisionZone).toHaveBeenCalledWith('zone-1');
    expect(provisioner.provisionZone).toHaveBeenCalledWith('zone-2');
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

  it('is idempotent: zones already active in the ledger are not re-counted as created', async () => {
    const { reconciler, provisioner } = await makeReconciler({
      zones: [{ id: 'zone-1' }, { id: 'zone-2' }],
      ledger: [ledgerRow('zone-1', 'active')],
    });

    const result = await reconciler.reconcile();

    expect(provisioner.provisionZone).toHaveBeenCalledTimes(2);
    expect(result.createdZoneIds).toEqual(['zone-2']);
    expect(provisioner.deactivateZone).not.toHaveBeenCalled();
  });
});

describe('ZoneAclReconciler.scheduledReconcile', () => {
  beforeEach(() => vi.clearAllMocks());

  it('swallows reconcile failures so the cron stays fail-soft', async () => {
    const { reconciler, db } = await makeReconciler({ zones: [] });
    db.zone.findMany.mockRejectedValueOnce(new Error('db down'));

    await expect(reconciler.scheduledReconcile()).resolves.toBeUndefined();
  });
});
