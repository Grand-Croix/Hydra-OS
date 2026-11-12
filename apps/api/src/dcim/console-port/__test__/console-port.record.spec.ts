import { ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import { CableTerminationType, ConsolePortType } from '@repo/database';
import { CONSOLE_PORT_TABLE } from '@repo/device-domain';
import { CABLED_PORT_DELETE_MESSAGE } from '@repo/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listPortRecords } from '../../connected-endpoint/port-page.query';
import { ConsolePortRecord } from '../console-port.record';

vi.mock('../../connected-endpoint/port-page.query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../connected-endpoint/port-page.query')>()),
  listPortRecords: vi.fn(),
}));

describe('ConsolePortRecord', () => {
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
    id: 'cp-1',
    deviceId,
    name: 'CP-01',
    type: ConsolePortType.RJ45,
    speed: 9600,
    description: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    vi.resetAllMocks();
    ActiveRecordRegistry.configureForTest({ consolePort: mockDelegate, device: mockDevice }, () => ({
      organizationId: supplierOrgId,
      permissions: new Set(['dcim:read', 'dcim:create', 'dcim:update', 'dcim:delete']),
    }));
  });

  afterEach(() => vi.resetAllMocks());

  describe('listPaginated', () => {
    const list = vi.mocked(listPortRecords);

    it('pages its own table through the shared port list and hydrates the ids with the parent device', async () => {
      const page = { data: [], meta: { page: 1, pageSize: 50, totalItems: 0, totalPages: 0 } };
      mockDelegate.findMany.mockResolvedValue([]);
      list.mockImplementation(async (_table, _query, _config, hydrate) => {
        await hydrate(['cp-1']);
        return page;
      });
      const query = { zoneId: 'zone-1', cabled: true };

      await expect(ConsolePortRecord.listPaginated(query)).resolves.toBe(page);

      expect(list).toHaveBeenCalledWith(
        CONSOLE_PORT_TABLE,
        query,
        expect.objectContaining({ searchableFields: ['name', 'description', 'device.name'] }),
        expect.any(Function),
      );
      expect(mockDelegate.findMany).toHaveBeenCalledWith({
        where: { id: { in: ['cp-1'] }, device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
    });
  });

  describe('findByIdOrThrow', () => {
    it('auto-scopes via parent device', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullPort);
      const found = await ConsolePortRecord.findByIdOrThrow('cp-1');
      expect(found.data.id).toBe('cp-1');
      expect(mockDelegate.findFirst).toHaveBeenCalledWith({
        where: { id: 'cp-1', device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
    });

    it('throws NotFoundException for a foreign-supplier console port', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(ConsolePortRecord.findByIdOrThrow('missing')).rejects.toThrow(NotFoundException);
    });

    it('cross-tenant isolation: a console port on a foreign-supplier device is invisible to the caller', async () => {
      const foreignPort = { ...fullPort };
      mockDelegate.findFirst.mockImplementation((args: { where: { device?: { supplierId?: string } } }) =>
        Promise.resolve(args.where.device?.supplierId === 'other-supplier' ? foreignPort : null),
      );

      await expect(ConsolePortRecord.findByIdOrThrow('cp-1')).rejects.toThrow(NotFoundException);
      expect(mockDelegate.findFirst).toHaveBeenCalledWith({
        where: { id: 'cp-1', device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
    });
  });

  describe('createForDevice', () => {
    it('creates when the parent device is owned by the caller', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue(null);
      mockDelegate.create.mockResolvedValue(fullPort);

      await ConsolePortRecord.createForDevice(deviceId, {
        name: 'CP-01',
        type: ConsolePortType.RJ45,
        speed: 9600,
      });

      expect(mockDevice.findUnique).toHaveBeenCalledWith({
        where: { id: deviceId, supplierId: supplierOrgId },
        select: { id: true },
      });
      expect(mockDelegate.create).toHaveBeenCalledWith(expect.objectContaining({ include: deviceInclude }));
    });

    it('rejects create when device is not owned by the caller', async () => {
      mockDevice.findUnique.mockResolvedValue(null);

      await expect(
        ConsolePortRecord.createForDevice(deviceId, { name: 'CP-01', type: ConsolePortType.RJ45 }),
      ).rejects.toThrow(NotFoundException);
      expect(mockDelegate.create).not.toHaveBeenCalled();
    });

    it('rejects duplicate name on the same device', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue({ id: 'existing' });

      await expect(
        ConsolePortRecord.createForDevice(deviceId, { name: 'CP-01', type: ConsolePortType.RJ45 }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('updateById', () => {
    it('updates within the caller supplier scope (relation filter lands in update WHERE)', async () => {
      const device = { id: deviceId, name: 'leaf-01', role: 'Switch' };
      mockDelegate.findFirst.mockResolvedValueOnce({ ...fullPort, device }).mockResolvedValueOnce(null);
      mockDelegate.update.mockResolvedValue({ ...fullPort, name: 'CP-02', device });

      const result = await ConsolePortRecord.updateById('cp-1', { name: 'CP-02' });

      expect(mockDelegate.findFirst).toHaveBeenNthCalledWith(1, {
        where: { id: 'cp-1', device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
      expect(mockDelegate.update).toHaveBeenCalledWith({
        where: { id: 'cp-1', device: { supplierId: supplierOrgId } },
        data: { name: 'CP-02' },
        include: deviceInclude,
      });
      expect(result.data.name).toBe('CP-02');
      expect(result.data.device).toEqual(device);
    });

    it('throws NotFoundException when the console port is not visible to the caller', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(ConsolePortRecord.updateById('cp-1', { name: 'x' })).rejects.toThrow(NotFoundException);
    });

    it('refreshes DB-bumped fields (e.g. updatedAt) on the record after save', async () => {
      const beforeUpdatedAt = new Date('2026-01-01T00:00:00Z');
      const afterUpdatedAt = new Date('2026-01-01T00:00:05Z');
      const before = { ...fullPort, updatedAt: beforeUpdatedAt };
      const after = { ...fullPort, name: 'CP-02', updatedAt: afterUpdatedAt };

      mockDelegate.findFirst.mockResolvedValueOnce(before).mockResolvedValueOnce(null);
      mockDelegate.update.mockResolvedValue(after);

      const result = await ConsolePortRecord.updateById('cp-1', { name: 'CP-02' });

      expect(result.data.updatedAt).toEqual(afterUpdatedAt);
      expect(result.data.name).toBe('CP-02');
    });
  });

  describe('deleteById', () => {
    const cableTermination = { findFirst: vi.fn() };

    beforeEach(() => {
      const client = { consolePort: mockDelegate, device: mockDevice, cableTermination, $transaction: vi.fn() };
      client.$transaction.mockImplementation((run: (tx: typeof client) => Promise<unknown>) => run(client));
      ActiveRecordRegistry.configureForTest(client, () => ({
        organizationId: supplierOrgId,
        permissions: new Set(['dcim:read', 'dcim:create', 'dcim:update', 'dcim:delete']),
      }));
    });

    it('refuses to delete a cabled console port and leaves it in place', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullPort);
      cableTermination.findFirst.mockResolvedValue({ id: 'ct-1' });

      await expect(ConsolePortRecord.deleteById('cp-1')).rejects.toThrow(
        new ConflictException(CABLED_PORT_DELETE_MESSAGE),
      );

      expect(cableTermination.findFirst).toHaveBeenCalledWith({
        where: {
          terminationType: CableTerminationType.CONSOLE_PORT,
          terminationId: { in: ['cp-1'] },
          cable: { deletedAt: null },
        },
        select: { id: true },
      });
      expect(mockDelegate.delete).not.toHaveBeenCalled();
    });
    it('deletes when the console port is visible to the caller (relation filter lands in delete WHERE)', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullPort);
      await ConsolePortRecord.deleteById('cp-1');
      expect(mockDelegate.delete).toHaveBeenCalledWith({
        where: { id: 'cp-1', device: { supplierId: supplierOrgId } },
      });
    });

    it('throws NotFoundException when the console port is not visible to the caller', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(ConsolePortRecord.deleteById('missing')).rejects.toThrow(NotFoundException);
    });
  });

  it('createForDevice fails closed when no request context is bound', async () => {
    ActiveRecordRegistry.configureForTest({ consolePort: mockDelegate, device: mockDevice }, null);
    await expect(
      ConsolePortRecord.createForDevice(deviceId, { name: 'CP-01', type: ConsolePortType.RJ45 }),
    ).rejects.toThrow(/Permission context required/);
  });
});
