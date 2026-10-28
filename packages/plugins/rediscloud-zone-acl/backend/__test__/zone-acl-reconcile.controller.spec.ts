import 'reflect-metadata';

import { PLUGIN_REQUEST_CONTEXT, type PluginRequestContext } from '@hydrahost/plugin-sdk';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { InstanceOperatorGuard } from '../operator.guard';
import { ZoneAclProvisionerService } from '../zone-acl-provisioner.service';
import { ZoneAclReconcileController } from '../zone-acl-reconcile.controller';
import { ZoneAclReconciler } from '../zone-acl-reconciler.service';

function makeCtx(overrides: Partial<PluginRequestContext> = {}): PluginRequestContext {
  return {
    userId: 'op-1',
    email: 'op@brokkr.local',
    firstName: 'Op',
    lastName: 'Erator',
    organizationId: 'org-1',
    role: 'Owner',
    isInstanceOperator: true,
    authType: 'session',
    requirePermission: vi.fn(),
    requireInstanceOperator: vi.fn(),
    requireSessionAuth: vi.fn(),
    ...overrides,
  };
}

async function build(reconciler: { reconcile: ReturnType<typeof vi.fn> }, provisioner: { fetchCredential: ReturnType<typeof vi.fn> }) {
  const moduleRef = await Test.createTestingModule({
    controllers: [ZoneAclReconcileController],
    providers: [
      { provide: ZoneAclReconciler, useValue: reconciler },
      { provide: ZoneAclProvisionerService, useValue: provisioner },
      { provide: PLUGIN_REQUEST_CONTEXT, useValue: makeCtx() },
    ],
  }).compile();
  return moduleRef.get(ZoneAclReconcileController);
}

describe('ZoneAclReconcileController', () => {
  let reconciler: { reconcile: ReturnType<typeof vi.fn> };
  let provisioner: { fetchCredential: ReturnType<typeof vi.fn> };
  let controller: ZoneAclReconcileController;

  beforeEach(async () => {
    reconciler = { reconcile: vi.fn() };
    provisioner = { fetchCredential: vi.fn() };
    controller = await build(reconciler, provisioner);
  });

  it('gates the whole controller behind the instance-operator guard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, ZoneAclReconcileController);
    expect(guards).toContain(InstanceOperatorGuard);
  });

  it('forwards reconcile to the reconciler', async () => {
    const result = { createdZoneIds: ['z1'], deactivatedZoneIds: [], errors: [] };
    reconciler.reconcile.mockResolvedValue(result);

    const handler = await controller.reconcile();
    const response = await handler({ body: {} });

    expect(reconciler.reconcile).toHaveBeenCalledTimes(1);
    expect(response).toEqual({ status: 200, body: result });
  });

  it('forwards the zone id from the path to fetchCredential', async () => {
    const credential = { zoneId: 'z1', userName: 'brokkr-spoke-z1', password: 'pw', encryptionKey: 'ek' };
    provisioner.fetchCredential.mockResolvedValue(credential);

    const handler = await controller.credential();
    const response = await handler({ params: { zoneId: 'z1' } });

    expect(provisioner.fetchCredential).toHaveBeenCalledWith('z1');
    expect(response).toEqual({ status: 200, body: credential });
  });
});
