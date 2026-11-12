import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import { CableTerminationType, PortType } from '@repo/database';
import { REAR_PORT_TABLE } from '@repo/device-domain';
import { CABLED_PORT_DELETE_MESSAGE, MAPPED_REAR_PORT_DELETE_MESSAGE } from '@repo/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listPortRecords } from '../../connected-endpoint/port-page.query';
import { RearPortRecord } from '../rear-port.record';

vi.mock('../../connected-endpoint/port-page.query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../connected-endpoint/port-page.query')>()),
  listPortRecords: vi.fn(),
}));

describe('RearPortRecord', () => {
  const mockDelegate = {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };

  const mockFrontPort = { count: vi.fn() };
  const mockDevice = { findUnique: vi.fn() };

  const supplierOrgId = 'supplier-org-1';
  const deviceId = 'device-1';
  const rearPortInclude = {
    device: { select: { id: true, name: true, role: true } },
    frontPorts: { select: { id: true, name: true, rearPortPosition: true }, orderBy: { rearPortPosition: 'asc' } },
  };

  const fullRearPort = {
    id: 'rp-1',
    deviceId,
    name: 'RP-01',
    type: PortType.MPO,
    positions: 12,
    description: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    vi.resetAllMocks();
    ActiveRecordRegistry.configureForTest(
      { rearPort: mockDelegate, frontPort: mockFrontPort, device: mockDevice },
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

    it('pages its own table through the shared port list and hydrates the ids with the device and front ports', async () => {
      mockDelegate.findMany.mockResolvedValue([]);
      list.mockImplementation(async (_table, _query, _config, hydrate) => {
        await hydrate(['rp-1']);
        return page;
      });
      const query = { zoneId: 'zone-1', type: PortType.MPO };

      await expect(RearPortRecord.listPaginated(query)).resolves.toBe(page);

      expect(list).toHaveBeenCalledWith(
        REAR_PORT_TABLE,
        query,
        expect.objectContaining({ searchableFields: ['name', 'description', 'device.name'] }),
        expect.any(Function),
      );
      expect(mockDelegate.findMany).toHaveBeenCalledWith({
        where: { id: { in: ['rp-1'] }, device: { supplierId: supplierOrgId } },
        include: rearPortInclude,
      });
    });
  });

  describe('findByIdOrThrow', () => {
    it('auto-scopes via parent device', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullRearPort);

      const found = await RearPortRecord.findByIdOrThrow('rp-1');
      expect(found.data.id).toBe('rp-1');
      expect(mockDelegate.findFirst).toHaveBeenCalledWith({
        where: { id: 'rp-1', device: { supplierId: supplierOrgId } },
        include: rearPortInclude,
      });
    });

    it('throws NotFoundException for a foreign-supplier rear port', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(RearPortRecord.findByIdOrThrow('missing')).rejects.toThrow(NotFoundException);
    });

    it('cross-tenant isolation: a rear port on a foreign-supplier device is invisible to the caller', async () => {
      const foreignPort = { ...fullRearPort };
      mockDelegate.findFirst.mockImplementation((args: { where: { device?: { supplierId?: string } } }) =>
        Promise.resolve(args.where.device?.supplierId === 'other-supplier' ? foreignPort : null),
      );

      await expect(RearPortRecord.findByIdOrThrow('rp-1')).rejects.toThrow(NotFoundException);
      expect(mockDelegate.findFirst).toHaveBeenCalledWith({
        where: { id: 'rp-1', device: { supplierId: supplierOrgId } },
        include: rearPortInclude,
      });
    });
  });

  describe('createForDevice', () => {
    it('creates when the parent device is owned by the caller', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue(null);
      mockDelegate.create.mockResolvedValue(fullRearPort);

      await RearPortRecord.createForDevice(deviceId, { name: 'RP-01', type: PortType.MPO, positions: 12 });

      expect(mockDevice.findUnique).toHaveBeenCalledWith({
        where: { id: deviceId, supplierId: supplierOrgId },
        select: { id: true },
      });
      expect(mockDelegate.create).toHaveBeenCalledWith({
        data: { deviceId, name: 'RP-01', type: PortType.MPO, positions: 12 },
        include: rearPortInclude,
      });
    });

    it('defaults positions to 1 when not provided', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue(null);
      mockDelegate.create.mockResolvedValue({ ...fullRearPort, positions: 1 });

      await RearPortRecord.createForDevice(deviceId, { name: 'RP-01', type: PortType.LC });

      expect(mockDelegate.create).toHaveBeenCalledWith({
        data: { deviceId, name: 'RP-01', type: PortType.LC, positions: 1 },
        include: rearPortInclude,
      });
    });

    it('rejects create when device is not owned by the caller', async () => {
      mockDevice.findUnique.mockResolvedValue(null);

      await expect(RearPortRecord.createForDevice(deviceId, { name: 'RP-01', type: PortType.MPO })).rejects.toThrow(
        NotFoundException,
      );
      expect(mockDelegate.create).not.toHaveBeenCalled();
    });

    it('rejects duplicate name on the same device', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue({ id: 'existing' });

      await expect(RearPortRecord.createForDevice(deviceId, { name: 'RP-01', type: PortType.MPO })).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('updateById', () => {
    it('updates within the caller supplier scope (relation filter lands in update WHERE)', async () => {
      mockDelegate.findFirst.mockResolvedValueOnce(fullRearPort).mockResolvedValueOnce(null);
      mockDelegate.update.mockResolvedValue({ ...fullRearPort, name: 'RP-02' });

      const result = await RearPortRecord.updateById('rp-1', { name: 'RP-02' });

      expect(mockDelegate.findFirst).toHaveBeenNthCalledWith(1, {
        where: { id: 'rp-1', device: { supplierId: supplierOrgId } },
        include: rearPortInclude,
      });
      expect(mockDelegate.update).toHaveBeenCalledWith({
        where: { id: 'rp-1', device: { supplierId: supplierOrgId } },
        data: { name: 'RP-02' },
        include: rearPortInclude,
      });
      expect(result.data.name).toBe('RP-02');
    });

    it('throws NotFoundException when the rear port is not visible to the caller', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(RearPortRecord.updateById('rp-1', { name: 'RP-02' })).rejects.toThrow(NotFoundException);
    });

    it('rejects positions reduction below front port count', async () => {
      mockDelegate.findFirst.mockResolvedValueOnce(fullRearPort);
      mockFrontPort.count.mockResolvedValue(8);

      await expect(RearPortRecord.updateById('rp-1', { positions: 6 })).rejects.toThrow(BadRequestException);
      expect(mockDelegate.update).not.toHaveBeenCalled();
    });

    it('allows positions increase', async () => {
      mockDelegate.findFirst.mockResolvedValueOnce(fullRearPort);
      mockFrontPort.count.mockResolvedValue(4);
      mockDelegate.update.mockResolvedValue({ ...fullRearPort, positions: 24 });

      const result = await RearPortRecord.updateById('rp-1', { positions: 24 });
      expect(result.data.positions).toBe(24);
    });

    it('refreshes DB-bumped fields (e.g. updatedAt) on the record after save', async () => {
      const beforeUpdatedAt = new Date('2026-01-01T00:00:00Z');
      const afterUpdatedAt = new Date('2026-01-01T00:00:05Z');
      const before = { ...fullRearPort, updatedAt: beforeUpdatedAt };
      const after = { ...fullRearPort, name: 'RP-02', updatedAt: afterUpdatedAt };

      mockDelegate.findFirst.mockResolvedValueOnce(before).mockResolvedValueOnce(null);
      mockDelegate.update.mockResolvedValue(after);

      const result = await RearPortRecord.updateById('rp-1', { name: 'RP-02' });

      expect(result.data.updatedAt).toEqual(afterUpdatedAt);
      expect(result.data.name).toBe('RP-02');
    });
  });

  describe('deleteById', () => {
    const cableTermination = { findFirst: vi.fn() };

    beforeEach(() => {
      const client = {
        rearPort: mockDelegate,
        frontPort: mockFrontPort,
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

    it('refuses to delete a cabled rear port and leaves it in place', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullRearPort);
      cableTermination.findFirst.mockResolvedValue({ id: 'ct-1' });

      await expect(RearPortRecord.deleteById('rp-1')).rejects.toThrow(
        new ConflictException(CABLED_PORT_DELETE_MESSAGE),
      );

      expect(cableTermination.findFirst).toHaveBeenCalledWith({
        where: {
          terminationType: CableTerminationType.REAR_PORT,
          terminationId: { in: ['rp-1'] },
          cable: { deletedAt: null },
        },
        select: { id: true },
      });
      expect(mockDelegate.delete).not.toHaveBeenCalled();
    });
    it('refuses to delete a rear port that front ports are mapped to and leaves it in place', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullRearPort);
      cableTermination.findFirst.mockResolvedValue(null);
      mockFrontPort.count.mockResolvedValue(2);

      await expect(RearPortRecord.deleteById('rp-1')).rejects.toThrow(
        new ConflictException(MAPPED_REAR_PORT_DELETE_MESSAGE),
      );

      expect(mockFrontPort.count).toHaveBeenCalledWith({ where: { rearPortId: 'rp-1' } });
      expect(mockDelegate.delete).not.toHaveBeenCalled();
    });

    it('deletes when the rear port is visible to the caller (relation filter lands in delete WHERE)', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullRearPort);

      await RearPortRecord.deleteById('rp-1');

      expect(mockDelegate.delete).toHaveBeenCalledWith({
        where: { id: 'rp-1', device: { supplierId: supplierOrgId } },
      });
    });

    it('throws NotFoundException when the rear port is not visible to the caller', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(RearPortRecord.deleteById('missing')).rejects.toThrow(NotFoundException);
    });
  });
});
