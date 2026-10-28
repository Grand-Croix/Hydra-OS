import type { PluginRequestContext } from '@hydrahost/plugin-sdk';
import { ForbiddenException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NetbirdZoneAccessController } from '../netbird-zone-access.controller';

const ZONE = '33333333-3333-4333-8333-333333333333';
const ORG = '99999999-9999-4999-8999-999999999999';
const USER = 'user-1';
const EMAIL = 'user@example.com';

function makeCtx(): PluginRequestContext {
  return {
    userId: USER,
    email: EMAIL,
    firstName: 'A',
    lastName: 'B',
    organizationId: ORG,
    role: 'Owner',
    isInstanceOperator: false,
    authType: 'session',
    requirePermission: vi.fn(),
    requireInstanceOperator: vi.fn(),
    requireOperator: vi.fn(),
    requireSessionAuth: vi.fn(),
  };
}

async function invoke(handler: unknown, args: unknown) {
  const route = handler as (a: unknown) => Promise<unknown>;
  return route(args);
}

describe('NetbirdZoneAccessController', () => {
  let ctx: PluginRequestContext;
  let jitGrant: { requestGrant: ReturnType<typeof vi.fn>; listGrants: ReturnType<typeof vi.fn> };
  let reconciler: { reconcileZoneForOrg: ReturnType<typeof vi.fn>; listLedgerForOrg: ReturnType<typeof vi.fn> };
  let bridgeSetupKeys: { mintForOrg: ReturnType<typeof vi.fn> };
  let controller: NetbirdZoneAccessController;

  beforeEach(() => {
    ctx = makeCtx();
    jitGrant = { requestGrant: vi.fn().mockResolvedValue({ id: 'g' }), listGrants: vi.fn().mockResolvedValue([]) };
    reconciler = {
      reconcileZoneForOrg: vi.fn().mockResolvedValue({ zoneId: ZONE }),
      listLedgerForOrg: vi.fn().mockResolvedValue([]),
    };
    bridgeSetupKeys = { mintForOrg: vi.fn().mockResolvedValue({ zoneId: ZONE, setupKey: 'plaintext' }) };
    controller = new NetbirdZoneAccessController(jitGrant as never, reconciler as never, bridgeSetupKeys as never, ctx);
  });

  it('reconcileZone gates on zone:update and passes the ctx organization', async () => {
    const result = await invoke(controller.reconcileZone(), { params: { zoneId: ZONE } });

    expect(ctx.requirePermission).toHaveBeenCalledWith('zone', 'update');
    expect(reconciler.reconcileZoneForOrg).toHaveBeenCalledWith(ZONE, ORG);
    expect(result).toEqual({ status: 200, body: { zoneId: ZONE } });
  });

  it('listLedger gates on zone:read and passes the ctx organization', async () => {
    const result = await invoke(controller.listLedger(), { params: { zoneId: ZONE } });

    expect(ctx.requirePermission).toHaveBeenCalledWith('zone', 'read');
    expect(reconciler.listLedgerForOrg).toHaveBeenCalledWith(ZONE, ORG);
    expect(result).toEqual({ status: 200, body: [] });
  });

  it('mintBridgeSetupKey gates on zone:update and passes the ctx organization', async () => {
    const result = await invoke(controller.mintBridgeSetupKey(), {
      params: { zoneId: ZONE },
      body: { bridgeName: 'edge-01' },
    });

    expect(ctx.requirePermission).toHaveBeenCalledWith('zone', 'update');
    expect(bridgeSetupKeys.mintForOrg).toHaveBeenCalledWith(ZONE, ORG, 'edge-01');
    expect(result).toEqual({ status: 200, body: { zoneId: ZONE, setupKey: 'plaintext' } });
  });

  it('requestGrant gates on zone:update and sources requester + org from ctx not body', async () => {
    const result = await invoke(controller.requestGrant(), { body: { zoneId: ZONE, ttlHours: 2 } });

    expect(ctx.requirePermission).toHaveBeenCalledWith('zone', 'update');
    expect(jitGrant.requestGrant).toHaveBeenCalledWith(ZONE, 2, { userId: USER, email: EMAIL }, ORG);
    expect(result).toEqual({ status: 200, body: { id: 'g' } });
  });

  it('listGrants gates on zone:read and forwards the optional zone filter', async () => {
    const result = await invoke(controller.listGrants(), { query: { zoneId: ZONE } });

    expect(ctx.requirePermission).toHaveBeenCalledWith('zone', 'read');
    expect(jitGrant.listGrants).toHaveBeenCalledWith(ORG, ZONE);
    expect(result).toEqual({ status: 200, body: [] });
  });

  it('propagates a ForbiddenException from requirePermission before touching the service', async () => {
    vi.mocked(ctx.requirePermission).mockImplementation(() => {
      throw new ForbiddenException();
    });

    await expect(invoke(controller.reconcileZone(), { params: { zoneId: ZONE } })).rejects.toThrow(ForbiddenException);
    await expect(invoke(controller.listLedger(), { params: { zoneId: ZONE } })).rejects.toThrow(ForbiddenException);
    await expect(invoke(controller.requestGrant(), { body: { zoneId: ZONE, ttlHours: 2 } })).rejects.toThrow(
      ForbiddenException,
    );
    await expect(invoke(controller.listGrants(), { query: {} })).rejects.toThrow(ForbiddenException);
    await expect(invoke(controller.mintBridgeSetupKey(), { params: { zoneId: ZONE }, body: {} })).rejects.toThrow(
      ForbiddenException,
    );

    expect(reconciler.reconcileZoneForOrg).not.toHaveBeenCalled();
    expect(reconciler.listLedgerForOrg).not.toHaveBeenCalled();
    expect(jitGrant.requestGrant).not.toHaveBeenCalled();
    expect(jitGrant.listGrants).not.toHaveBeenCalled();
    expect(bridgeSetupKeys.mintForOrg).not.toHaveBeenCalled();
  });
});
