import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import { CableTerminationType, FeedLegPhase, PowerOutletType } from '@repo/database';
import { POWER_OUTLET_TABLE } from '@repo/device-domain';
import { CABLED_PORT_DELETE_MESSAGE } from '@repo/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listPortRecords } from '../../connected-endpoint/port-page.query';
import { PowerOutletRecord } from '../power-outlet.record';

vi.mock('../../connected-endpoint/port-page.query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../connected-endpoint/port-page.query')>()),
  listPortRecords: vi.fn(),
}));

describe('PowerOutletRecord', () => {
  const mockDelegate = {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const mockDevice = { findUnique: vi.fn() };
  const mockPowerPort = { findFirst: vi.fn() };

  const supplierOrgId = 'supplier-org-1';
  const deviceInclude = {
    device: { select: { id: true, name: true, role: true } },
    powerPort: { select: { id: true, name: true, description: true } },
  };
  const deviceId = 'device-1';

  const fullOutlet = {
    id: 'po-1',
    deviceId,
    name: 'Outlet-01',
    type: PowerOutletType.IEC_C13,
    feedLegPhase: FeedLegPhase.A,
    description: null,
    powerPortId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const inletOn = (onDeviceId: string) => ({
    id: 'pp-1',
    name: 'Inlet',
    type: null,
    maximumDraw: null,
    allocatedDraw: null,
    description: null,
    deviceId: onDeviceId,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  beforeEach(() => {
    vi.resetAllMocks();
    ActiveRecordRegistry.configureForTest(
      { powerOutlet: mockDelegate, device: mockDevice, powerPort: mockPowerPort },
      () => ({
        organizationId: supplierOrgId,
        permissions: new Set(['dcim:read', 'dcim:create', 'dcim:update', 'dcim:delete']),
      }),
    );
  });

  afterEach(() => vi.resetAllMocks());

  describe('listPaginated', () => {
    const list = vi.mocked(listPortRecords);
    const page = { data: [], meta: { page: 1, pageSize: 50, totalItems: 0, totalPages: 0 } };

    it('pages its own table through the shared port list and hydrates the ids with the parent device', async () => {
      mockDelegate.findMany.mockResolvedValue([]);
      list.mockImplementation(async (_table, _query, _config, hydrate) => {
        await hydrate(['po-1']);
        return page;
      });
      const query = { zoneId: 'zone-1', cabled: true };

      await expect(PowerOutletRecord.listPaginated(query)).resolves.toBe(page);

      expect(list).toHaveBeenCalledWith(
        POWER_OUTLET_TABLE,
        query,
        expect.objectContaining({ searchableFields: ['name', 'description', 'device.name'] }),
        expect.any(Function),
        expect.any(Function),
      );
      expect(mockDelegate.findMany).toHaveBeenCalledWith({
        where: { id: { in: ['po-1'] }, device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
    });

    it('adds the feed side condition only when the query names a side', async () => {
      list.mockResolvedValue(page);

      await PowerOutletRecord.listPaginated({ feedSide: 'B' });

      const conditions = list.mock.calls[0][4]?.([]);
      expect(conditions).toHaveLength(1);
      expect(conditions?.[0].values).toContain('B');
    });
  });

  describe('findByIdOrThrow', () => {
    it('auto-scopes via parent device', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullOutlet);
      const found = await PowerOutletRecord.findByIdOrThrow('po-1');
      expect(found.data.id).toBe('po-1');
      expect(mockDelegate.findFirst).toHaveBeenCalledWith({
        where: { id: 'po-1', device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
    });

    it('throws NotFoundException for a foreign-supplier power outlet', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(PowerOutletRecord.findByIdOrThrow('missing')).rejects.toThrow(NotFoundException);
    });

    it('cross-tenant isolation: a power outlet on a foreign-supplier device is invisible to the caller', async () => {
      const foreignOutlet = { ...fullOutlet };
      mockDelegate.findFirst.mockImplementation((args: { where: { device?: { supplierId?: string } } }) =>
        Promise.resolve(args.where.device?.supplierId === 'other-supplier' ? foreignOutlet : null),
      );

      await expect(PowerOutletRecord.findByIdOrThrow('po-1')).rejects.toThrow(NotFoundException);
      expect(mockDelegate.findFirst).toHaveBeenCalledWith({
        where: { id: 'po-1', device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
    });
  });

  describe('createForDevice', () => {
    it('creates when the parent device is owned by the caller', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue(null);
      mockDelegate.create.mockResolvedValue(fullOutlet);

      await PowerOutletRecord.createForDevice(deviceId, {
        name: 'Outlet-01',
        type: PowerOutletType.IEC_C13,
        feedLegPhase: FeedLegPhase.A,
      });

      expect(mockDevice.findUnique).toHaveBeenCalledWith({
        where: { id: deviceId, supplierId: supplierOrgId },
        select: { id: true },
      });
      expect(mockDelegate.create).toHaveBeenCalledWith(expect.objectContaining({ include: deviceInclude }));
    });

    it('rejects create when device is not owned by the caller', async () => {
      mockDevice.findUnique.mockResolvedValue(null);

      await expect(PowerOutletRecord.createForDevice(deviceId, { name: 'Outlet-01' })).rejects.toThrow(
        NotFoundException,
      );
      expect(mockDelegate.create).not.toHaveBeenCalled();
    });

    it('stores the inlet when it sits on the same device', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue(null);
      mockPowerPort.findFirst.mockResolvedValue(inletOn(deviceId));
      mockDelegate.create.mockResolvedValue({ ...fullOutlet, powerPortId: 'pp-1' });

      await PowerOutletRecord.createForDevice(deviceId, { name: 'Outlet-01', powerPortId: 'pp-1' });

      expect(mockDelegate.create.mock.calls[0][0].data.powerPortId).toBe('pp-1');
    });

    it('rejects an inlet that belongs to another device', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue(null);
      mockPowerPort.findFirst.mockResolvedValue(inletOn('device-2'));

      await expect(
        PowerOutletRecord.createForDevice(deviceId, { name: 'Outlet-01', powerPortId: 'pp-other' }),
      ).rejects.toThrow(BadRequestException);
      expect(mockDelegate.create).not.toHaveBeenCalled();
    });

    it('rejects duplicate name on the same device', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue({ id: 'existing' });

      await expect(PowerOutletRecord.createForDevice(deviceId, { name: 'Outlet-01' })).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('updateById', () => {
    it('updates within the caller supplier scope (relation filter lands in update WHERE)', async () => {
      mockDelegate.findFirst.mockResolvedValueOnce(fullOutlet).mockResolvedValueOnce(null);
      mockDelegate.update.mockResolvedValue({ ...fullOutlet, name: 'Outlet-02' });

      const result = await PowerOutletRecord.updateById('po-1', { name: 'Outlet-02' });

      expect(mockDelegate.findFirst).toHaveBeenNthCalledWith(1, {
        where: { id: 'po-1', device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
      expect(mockDelegate.update).toHaveBeenCalledWith({
        where: { id: 'po-1', device: { supplierId: supplierOrgId } },
        data: { name: 'Outlet-02' },
        include: deviceInclude,
      });
      expect(result.data.name).toBe('Outlet-02');
    });

    it('throws NotFoundException when the power outlet is not visible to the caller', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(PowerOutletRecord.updateById('po-1', { name: 'x' })).rejects.toThrow(NotFoundException);
    });

    it('rejects moving the outlet onto an inlet of another device', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullOutlet);
      mockPowerPort.findFirst.mockResolvedValue(inletOn('device-2'));

      await expect(PowerOutletRecord.updateById('po-1', { powerPortId: 'pp-other' })).rejects.toThrow(
        BadRequestException,
      );
      expect(mockDelegate.update).not.toHaveBeenCalled();
    });

    it('rejects update when new name conflicts on same device', async () => {
      mockDelegate.findFirst.mockResolvedValueOnce(fullOutlet).mockResolvedValueOnce({ id: 'other' });

      await expect(PowerOutletRecord.updateById('po-1', { name: 'Outlet-02' })).rejects.toThrow(ConflictException);
      expect(mockDelegate.update).not.toHaveBeenCalled();
    });

    it('refreshes DB-bumped fields (e.g. updatedAt) on the record after save', async () => {
      const beforeUpdatedAt = new Date('2026-01-01T00:00:00Z');
      const afterUpdatedAt = new Date('2026-01-01T00:00:05Z');
      const before = { ...fullOutlet, updatedAt: beforeUpdatedAt };
      const after = { ...fullOutlet, name: 'Outlet-02', updatedAt: afterUpdatedAt };

      mockDelegate.findFirst.mockResolvedValueOnce(before).mockResolvedValueOnce(null);
      mockDelegate.update.mockResolvedValue(after);

      const result = await PowerOutletRecord.updateById('po-1', { name: 'Outlet-02' });

      expect(result.data.updatedAt).toEqual(afterUpdatedAt);
      expect(result.data.name).toBe('Outlet-02');
    });
  });

  describe('deleteById', () => {
    const cableTermination = { findFirst: vi.fn() };

    beforeEach(() => {
      const client = {
        powerOutlet: mockDelegate,
        powerPort: mockPowerPort,
        device: mockDevice,
        cableTermination,
        $transaction: vi.fn(),
      };
      client.$transaction.mockImplementation((run: (tx: typeof client) => Promise<unknown>) => run(client));
      ActiveRecordRegistry.configureForTest(client, () => ({
        organizationId: supplierOrgId,
        permissions: new Set(['dcim:read', 'dcim:create', 'dcim:update', 'dcim:delete']),
      }));
    });

    it('refuses to delete a cabled power outlet and leaves it in place', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullOutlet);
      cableTermination.findFirst.mockResolvedValue({ id: 'ct-1' });

      await expect(PowerOutletRecord.deleteById('po-1')).rejects.toThrow(
        new ConflictException(CABLED_PORT_DELETE_MESSAGE),
      );

      expect(cableTermination.findFirst).toHaveBeenCalledWith({
        where: {
          terminationType: CableTerminationType.POWER_OUTLET,
          terminationId: { in: ['po-1'] },
          cable: { deletedAt: null },
        },
        select: { id: true },
      });
      expect(mockDelegate.delete).not.toHaveBeenCalled();
    });
    it('deletes when the power outlet is visible to the caller (relation filter lands in delete WHERE)', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullOutlet);
      await PowerOutletRecord.deleteById('po-1');
      expect(mockDelegate.delete).toHaveBeenCalledWith({
        where: { id: 'po-1', device: { supplierId: supplierOrgId } },
      });
    });

    it('throws NotFoundException when the power outlet is not visible to the caller', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(PowerOutletRecord.deleteById('missing')).rejects.toThrow(NotFoundException);
    });
  });

  it('createForDevice fails closed when no request context is bound', async () => {
    ActiveRecordRegistry.configureForTest(
      { powerOutlet: mockDelegate, device: mockDevice, powerPort: mockPowerPort },
      null,
    );
    await expect(PowerOutletRecord.createForDevice(deviceId, { name: 'Outlet-01' })).rejects.toThrow(
      /Permission context required/,
    );
  });
});
