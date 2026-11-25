// Proves a zone controller update is scoped to the caller's live zone controllers and writes only the shared device columns.
import { ActiveRecordRegistry } from '@repo/active-record';
import { DeviceRole, DeviceStatus } from '@repo/database';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZctrlRecord } from '../zctrl.record';

describe('ZctrlRecord.updateByDeviceId', () => {
  const bridge = {
    id: 'bridge-1',
    supplierId: 'org-1',
    role: DeviceRole.Bridge,
    name: 'BR-1',
    nickname: null,
    systemSerial: null,
    chassisSerial: null,
    assetTag: null,
    description: null,
    status: DeviceStatus.ACTIVE,
    deviceModelId: null,
    zoneId: 'zone-1',
    deletedAt: null,
  };
  const device = { findFirst: vi.fn(), update: vi.fn() };
  const client = { device, $executeRaw: vi.fn(), $transaction: vi.fn() };

  beforeEach(() => {
    vi.resetAllMocks();
    client.$transaction.mockImplementation((fn: (tx: typeof client) => Promise<unknown>) => fn(client));
    ActiveRecordRegistry.configureForTest(client, () => ({
      organizationId: 'org-1',
      permissions: new Set(['device:read', 'device:update']),
    }));
  });

  it('writes the changed columns on the org zone controller', async () => {
    device.findFirst.mockResolvedValueOnce(bridge).mockResolvedValueOnce(null);
    device.update.mockResolvedValue({ ...bridge, systemSerial: 'SN-2', assetTag: 'AT-2' });

    const { record, change } = await ZctrlRecord.updateByDeviceId('bridge-1', {
      systemSerial: 'SN-2',
      assetTag: 'AT-2',
    });

    expect(device.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'bridge-1',
      role: DeviceRole.Bridge,
      supplierId: 'org-1',
      deletedAt: null,
    });
    expect(device.update.mock.calls[0][0].data).toEqual({ systemSerial: 'SN-2', assetTag: 'AT-2' });
    expect(change.fields).toEqual(['systemSerial', 'assetTag']);
    expect(client.$executeRaw).toHaveBeenCalledTimes(2);
    expect(record.data.systemSerial).toBe('SN-2');
  });

  it('throws NotFoundException for a zone controller outside the org', async () => {
    device.findFirst.mockResolvedValue(null);

    await expect(ZctrlRecord.updateByDeviceId('other', { nickname: 'x' })).rejects.toThrow('Zone controller not found');
    expect(device.update).not.toHaveBeenCalled();
  });
});
