// proves the operator plugin seam reaches every hub commissioning route, validates input against the
// hub contract, and runs through the operator (zone-org) services rather than the tenant ones.
import { PLUGIN_COMMISSIONING_OPERATIONS } from '@hydrahost/plugin-sdk';
import { commissioningRoutes } from '@repo/api-client';
import { describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';

import { HostPluginCommissioningRequests } from '../host-plugin-commissioning-requests';

const ZONE_ID = '11111111-1111-4111-8111-111111111111';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';

function makeAdapter() {
  const commissioning = {
    scanZoneManagementSubnets: vi.fn(async () => ({ sessionId: 's', subnets: [] })),
    cancelCommissioning: vi.fn(async () => ({ success: true, message: 'Cancelled' })),
    refreshEnrichment: vi.fn(async (_zoneId: string, devices: unknown[]) => devices),
  };
  const diagnostics = { getPreflight: vi.fn(async () => ({ zoneId: ZONE_ID })) };
  const adapter = new HostPluginCommissioningRequests(commissioning as never, diagnostics as never);
  return { adapter, commissioning, diagnostics };
}

describe('HostPluginCommissioningRequests', () => {
  it('names every hub commissioning route as an operation, and nothing else', () => {
    expect([...PLUGIN_COMMISSIONING_OPERATIONS].sort()).toEqual(Object.keys(commissioningRoutes).sort());
  });

  it('runs a device action through the operator service with the path params', async () => {
    const { adapter, commissioning } = makeAdapter();
    const result = await adapter.request({
      operation: 'cancelCommissioning',
      params: { zoneId: ZONE_ID, deviceId: DEVICE_ID },
    });
    expect(commissioning.cancelCommissioning).toHaveBeenCalledWith(ZONE_ID, DEVICE_ID);
    expect(result).toEqual({ success: true, message: 'Cancelled' });
  });

  it('answers the refresh route in its contract shape', async () => {
    const { adapter } = makeAdapter();
    await expect(
      adapter.request({
        operation: 'refreshCommissioningEnrichment',
        params: { zoneId: ZONE_ID },
        body: { devices: [] },
      }),
    ).resolves.toEqual({ devices: [] });
  });

  it('rejects a body that fails the hub contract before reaching the service', async () => {
    const { adapter, commissioning } = makeAdapter();
    await expect(
      adapter.request({ operation: 'scanZoneManagementSubnets', params: { zoneId: ZONE_ID }, body: { subnets: 'x' } }),
    ).rejects.toBeInstanceOf(ZodError);
    expect(commissioning.scanZoneManagementSubnets).not.toHaveBeenCalled();
  });

  it('rejects missing path params', async () => {
    const { adapter, diagnostics } = makeAdapter();
    await expect(adapter.request({ operation: 'getCommissioningPreflight', params: {} })).rejects.toBeInstanceOf(
      ZodError,
    );
    expect(diagnostics.getPreflight).not.toHaveBeenCalled();
  });
});
