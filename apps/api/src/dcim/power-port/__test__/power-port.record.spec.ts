import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import { CableTerminationType, PowerPortType } from '@repo/database';
import { filterPills, POWER_PORT_TABLE } from '@repo/device-domain';
import { CABLED_PORT_DELETE_MESSAGE } from '@repo/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listPortRecords } from '../../connected-endpoint/port-page.query';
import { PowerPortRecord } from '../power-port.record';

vi.mock('../../connected-endpoint/port-page.query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../connected-endpoint/port-page.query')>()),
  listPortRecords: vi.fn(),
}));

describe('PowerPortRecord', () => {
  const mockDelegate = {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const mockDevice = { findUnique: vi.fn() };

  const supplierOrgId = 'supplier-org-1';
  const deviceInclude = { device: { select: { id: true, name: true, role: true } } };
  const deviceId = 'device-1';

  const fullPort = {
    id: 'pp-1',
    deviceId,
    name: 'PSU1',
    type: PowerPortType.IEC_C14,
    maximumDraw: 800,
    allocatedDraw: 500,
    description: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    vi.resetAllMocks();
    ActiveRecordRegistry.configureForTest({ powerPort: mockDelegate, device: mockDevice }, () => ({
      organizationId: supplierOrgId,
      permissions: new Set(['dcim:read', 'dcim:create', 'dcim:update', 'dcim:delete']),
    }));
  });

  afterEach(() => vi.resetAllMocks());

  describe('listPaginated', () => {
    const list = vi.mocked(listPortRecords);
    const page = { data: [], meta: { page: 1, pageSize: 50, totalItems: 0, totalPages: 0 } };

    it('pages its own table through the shared port list and hydrates the ids with the parent device', async () => {
      mockDelegate.findMany.mockResolvedValue([]);
      list.mockImplementation(async (_table, _query, _config, hydrate) => {
        await hydrate(['pp-1']);
        return page;
      });
      const query = { zoneId: 'zone-1', cabled: true };

      await expect(PowerPortRecord.listPaginated(query)).resolves.toBe(page);

      expect(list).toHaveBeenCalledWith(
        POWER_PORT_TABLE,
        query,
        expect.objectContaining({ searchableFields: ['name', 'description', 'device.name'] }),
        expect.any(Function),
        expect.any(Function),
      );
      expect(mockDelegate.findMany).toHaveBeenCalledWith({
        where: { id: { in: ['pp-1'] }, device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
    });

    it('adds the feed side condition only when the query names a side', async () => {
      list.mockResolvedValue(page);

      await PowerPortRecord.listPaginated({ feedSide: 'B' });

      const conditions = list.mock.calls[0][4]?.([]);
      expect(conditions).toHaveLength(1);
      expect(conditions?.[0].values).toContain('B');
    });

    it('ORs the feed side pills and drops a value that is not a side', async () => {
      list.mockResolvedValue(page);

      const query = { filters: 'feedSide:eq:A|feedSide:eq:B|feedSide:eq:C' };
      await PowerPortRecord.listPaginated(query);

      const conditions = list.mock.calls[0][4]?.(filterPills(query));
      expect(conditions).toHaveLength(1);
      expect(conditions?.[0].text).toContain(' OR ');
      expect(conditions?.[0].values).toEqual(expect.arrayContaining(['A', 'B']));
      expect(conditions?.[0].values).not.toContain('C');
    });
  });

  describe('findByIdOrThrow', () => {
    it('auto-scopes via parent device', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullPort);
      const found = await PowerPortRecord.findByIdOrThrow('pp-1');
      expect(found.data.id).toBe('pp-1');
      expect(mockDelegate.findFirst).toHaveBeenCalledWith({
        where: { id: 'pp-1', device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
    });

    it('throws NotFoundException for a foreign-supplier power port', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(PowerPortRecord.findByIdOrThrow('missing')).rejects.toThrow(NotFoundException);
    });

    it('cross-tenant isolation: a power port on a foreign-supplier device is invisible to the caller', async () => {
      const foreignPort = { ...fullPort };
      mockDelegate.findFirst.mockImplementation((args: { where: { device?: { supplierId?: string } } }) =>
        Promise.resolve(args.where.device?.supplierId === 'other-supplier' ? foreignPort : null),
      );

      await expect(PowerPortRecord.findByIdOrThrow('pp-1')).rejects.toThrow(NotFoundException);
      expect(mockDelegate.findFirst).toHaveBeenCalledWith({
        where: { id: 'pp-1', device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
    });
  });

  describe('createForDevice', () => {
    it('creates when the parent device is owned by the caller', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue(null);
      mockDelegate.create.mockResolvedValue(fullPort);

      await PowerPortRecord.createForDevice(deviceId, {
        name: 'PSU1',
        type: PowerPortType.IEC_C14,
        maximumDraw: 800,
        allocatedDraw: 500,
      });

      expect(mockDevice.findUnique).toHaveBeenCalledWith({
        where: { id: deviceId, supplierId: supplierOrgId },
        select: { id: true },
      });
      expect(mockDelegate.create).toHaveBeenCalledWith(expect.objectContaining({ include: deviceInclude }));
    });

    it('rejects create when device is not owned by the caller', async () => {
      mockDevice.findUnique.mockResolvedValue(null);

      await expect(PowerPortRecord.createForDevice(deviceId, { name: 'PSU1' })).rejects.toThrow(NotFoundException);
      expect(mockDelegate.create).not.toHaveBeenCalled();
    });

    it('rejects duplicate name on the same device', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue({ id: 'existing' });

      await expect(PowerPortRecord.createForDevice(deviceId, { name: 'PSU1' })).rejects.toThrow(ConflictException);
    });

    it('rejects create when allocatedDraw exceeds maximumDraw', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue(null);

      await expect(
        PowerPortRecord.createForDevice(deviceId, { name: 'PSU1', maximumDraw: 500, allocatedDraw: 800 }),
      ).rejects.toThrow(BadRequestException);
      expect(mockDelegate.create).not.toHaveBeenCalled();
    });
  });

  describe('updateById', () => {
    it('updates within the caller supplier scope (relation filter lands in update WHERE)', async () => {
      mockDelegate.findFirst.mockResolvedValueOnce(fullPort).mockResolvedValueOnce(null);
      mockDelegate.update.mockResolvedValue({ ...fullPort, name: 'PSU2' });

      const result = await PowerPortRecord.updateById('pp-1', { name: 'PSU2' });

      expect(mockDelegate.findFirst).toHaveBeenNthCalledWith(1, {
        where: { id: 'pp-1', device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
      expect(mockDelegate.update).toHaveBeenCalledWith({
        where: { id: 'pp-1', device: { supplierId: supplierOrgId } },
        data: { name: 'PSU2' },
        include: deviceInclude,
      });
      expect(result.data.name).toBe('PSU2');
    });

    it('throws NotFoundException when the power port is not visible to the caller', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(PowerPortRecord.updateById('pp-1', { name: 'x' })).rejects.toThrow(NotFoundException);
    });

    it('rejects update when new name conflicts on same device', async () => {
      mockDelegate.findFirst.mockResolvedValueOnce(fullPort).mockResolvedValueOnce({ id: 'other' });

      await expect(PowerPortRecord.updateById('pp-1', { name: 'PSU2' })).rejects.toThrow(ConflictException);
      expect(mockDelegate.update).not.toHaveBeenCalled();
    });

    it('rejects update when new allocatedDraw exceeds existing maximumDraw', async () => {
      mockDelegate.findFirst.mockResolvedValueOnce(fullPort);

      await expect(PowerPortRecord.updateById('pp-1', { allocatedDraw: 1200 })).rejects.toThrow(BadRequestException);
      expect(mockDelegate.update).not.toHaveBeenCalled();
    });

    it('rejects update when new maximumDraw falls below existing allocatedDraw', async () => {
      mockDelegate.findFirst.mockResolvedValueOnce(fullPort);

      await expect(PowerPortRecord.updateById('pp-1', { maximumDraw: 100 })).rejects.toThrow(BadRequestException);
      expect(mockDelegate.update).not.toHaveBeenCalled();
    });

    it('refreshes DB-bumped fields (e.g. updatedAt) on the record after save', async () => {
      const beforeUpdatedAt = new Date('2026-01-01T00:00:00Z');
      const afterUpdatedAt = new Date('2026-01-01T00:00:05Z');
      const before = { ...fullPort, updatedAt: beforeUpdatedAt };
      const after = { ...fullPort, name: 'PSU2', updatedAt: afterUpdatedAt };

      mockDelegate.findFirst.mockResolvedValueOnce(before).mockResolvedValueOnce(null);
      mockDelegate.update.mockResolvedValue(after);

      const result = await PowerPortRecord.updateById('pp-1', { name: 'PSU2' });

      expect(result.data.updatedAt).toEqual(afterUpdatedAt);
      expect(result.data.name).toBe('PSU2');
    });
  });

  describe('deleteById', () => {
    const cableTermination = { findFirst: vi.fn() };

    beforeEach(() => {
      const client = { powerPort: mockDelegate, device: mockDevice, cableTermination, $transaction: vi.fn() };
      client.$transaction.mockImplementation((run: (tx: typeof client) => Promise<unknown>) => run(client));
      ActiveRecordRegistry.configureForTest(client, () => ({
        organizationId: supplierOrgId,
        permissions: new Set(['dcim:read', 'dcim:create', 'dcim:update', 'dcim:delete']),
      }));
    });

    it('refuses to delete a cabled power port and leaves it in place', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullPort);
      cableTermination.findFirst.mockResolvedValue({ id: 'ct-1' });

      await expect(PowerPortRecord.deleteById('pp-1')).rejects.toThrow(
        new ConflictException(CABLED_PORT_DELETE_MESSAGE),
      );

      expect(cableTermination.findFirst).toHaveBeenCalledWith({
        where: {
          terminationType: CableTerminationType.POWER_PORT,
          terminationId: { in: ['pp-1'] },
          cable: { deletedAt: null },
        },
        select: { id: true },
      });
      expect(mockDelegate.delete).not.toHaveBeenCalled();
    });
    it('deletes when the power port is visible to the caller (relation filter lands in delete WHERE)', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullPort);
      await PowerPortRecord.deleteById('pp-1');
      expect(mockDelegate.delete).toHaveBeenCalledWith({
        where: { id: 'pp-1', device: { supplierId: supplierOrgId } },
      });
    });

    it('throws NotFoundException when the power port is not visible to the caller', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(PowerPortRecord.deleteById('missing')).rejects.toThrow(NotFoundException);
    });
  });

  it('createForDevice fails closed when no request context is bound', async () => {
    ActiveRecordRegistry.configureForTest({ powerPort: mockDelegate, device: mockDevice }, null);
    await expect(PowerPortRecord.createForDevice(deviceId, { name: 'PSU1' })).rejects.toThrow(
      /Permission context required/,
    );
  });
});
