import type { PluginRequestContext } from '@hydrahost/plugin-sdk';
import { createTestRequestContext } from '@hydrahost/plugin-sdk/testing';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { contractFragment } from '../../contract';
import { NetbirdErrorResponseSchema } from '../../schemas';
import { NetbirdZoneAccessController } from '../netbird-zone-access.controller';
import { ACTIVE_ZCTRL_ID, ACTIVE_ZONE_ID, DELETED_ZONE_ID, planModeHarness } from './plan-mode.harness';

function operatorContext(): PluginRequestContext {
  return createTestRequestContext({
    email: 'ops@example.com',
    firstName: 'A',
    lastName: 'B',
    organizationId: '99999999-9999-4999-8999-999999999999',
    role: 'Owner',
    isInstanceOperator: true,
  });
}

function controllerOver(harness: ReturnType<typeof planModeHarness>) {
  return new NetbirdZoneAccessController(
    harness.jitGrant,
    harness.reconciler,
    harness.zctrlSetupKeys,
    harness.runner,
    harness.state,
    operatorContext(),
    '',
  );
}

function expectNothingWritten(harness: ReturnType<typeof planModeHarness>) {
  expect(harness.netbirdWrites).toEqual([]);
  expect(harness.dbWrites).toEqual([]);
}

describe('plan mode against a NetBird and a database that fail every write', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reconciles an active zone into the writes it would make', async () => {
    const harness = planModeHarness();

    const result = await harness.reconciler.reconcileZone(ACTIVE_ZONE_ID);

    expect(result.tornDown).toBe(false);
    expect(result.plan).toEqual([
      { op: 'update', target: 'group', name: 'Brokkr Zone (a1b2c3) - zone-a', id: 'g-zone' },
      { op: 'update', target: 'group', name: 'Brokkr Bridges', id: 'grp-bridges' },
      { op: 'create', target: 'router' },
      { op: 'create', target: 'networkResource', name: 'a1b2c3-bmc-10.0.0.0/24' },
      { op: 'create', target: 'policy', name: 'Brokkr Zone (a1b2c3) - zone-a' },
    ]);
    expect(harness.netbirdReads).toEqual(
      expect.arrayContaining(['/api/groups', '/api/peers', '/api/groups/g-zone', '/api/networks/net-1/routers']),
    );
    expectNothingWritten(harness);
  });

  it('plans the teardown of a soft-deleted zone and keeps its grants and its zone controller keys', async () => {
    const harness = planModeHarness();

    const result = await harness.reconciler.reconcileZone(DELETED_ZONE_ID);

    expect(result.tornDown).toBe(true);
    expect(result.plan).toEqual([
      { op: 'delete', target: 'setupKey', id: 'sk-bridge-del' },
      { op: 'delete', target: 'setupKey', id: 'sk-del' },
      { op: 'delete', target: 'policy', id: 'pol-del' },
      { op: 'delete', target: 'router', id: 'router-del' },
      { op: 'delete', target: 'network', id: 'net-del' },
      { op: 'delete', target: 'group', id: 'g-del' },
    ]);
    expectNothingWritten(harness);
  });

  it('answers the reconcile routes with plans', async () => {
    const harness = planModeHarness();
    const controller = controllerOver(harness);

    const zone = await controller.reconcileZone()({ params: { zoneId: ACTIVE_ZONE_ID }, body: {}, headers: {} });
    const all = await controller.reconcileAllZones()({ body: {}, headers: {} });

    expect(zone.status).toBe(200);
    expect(all).toMatchObject({ status: 200, body: { mode: 'plan', errors: [] } });
    expect(all.status === 200 && all.body.results.map(({ zoneId, tornDown }) => [zoneId, tornDown])).toEqual([
      [ACTIVE_ZONE_ID, false],
      [DELETED_ZONE_ID, true],
    ]);
    expectNothingWritten(harness);
  });

  it('runs the nightly pass and the grant cleanup with no write and no error', async () => {
    const harness = planModeHarness();
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await harness.cron.reconcileAll();
    await harness.cron.cleanupGrants();
    await harness.jitGrant.revokeActiveForZone(ACTIVE_ZONE_ID);

    expect(error).not.toHaveBeenCalled();
    expect(harness.netbirdReads).toContain('/api/groups');
    expectNothingWritten(harness);
  });

  it('refuses a grant and a zone controller setup key with the 503 the contract declares', async () => {
    const harness = planModeHarness();
    const controller = controllerOver(harness);

    const grant = controller.requestGrant()({ body: { zoneId: ACTIVE_ZONE_ID, ttlHours: 24 }, headers: {} });
    const mint = controller.mintZctrlSetupKey()({
      params: { zoneId: ACTIVE_ZONE_ID },
      body: { bridgeId: ACTIVE_ZCTRL_ID },
      headers: {},
    });

    await expect(grant).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(mint).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(mint).rejects.toThrow('A zone controller setup key is refused: the NetBird plugin runs in plan mode');
    expect(contractFragment.netbirdRequestGrant.responses[503]).toBe(NetbirdErrorResponseSchema);
    expect(contractFragment.netbirdMintBridgeSetupKey.responses[503]).toBe(NetbirdErrorResponseSchema);
    expect(harness.netbirdWrites).toEqual([]);
    expect(harness.netbirdReads).toEqual([]);
    expect(harness.dbWrites).toEqual([]);
  });
});
