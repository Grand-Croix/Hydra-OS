import { ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import { CableTerminationType, ConsolePortType } from '@repo/database';
import { CONSOLE_SERVER_PORT_TABLE } from '@repo/device-domain';
import { CABLED_PORT_DELETE_MESSAGE } from '@repo/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listPortRecords } from '../../connected-endpoint/port-page.query';
import { ConsoleServerPortRecord } from '../console-server-port.record';

vi.mock('../../connected-endpoint/port-page.query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../connected-endpoint/port-page.query')>()),
  listPortRecords: vi.fn(),
}));

describe('ConsoleServerPortRecord', () => {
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
    id: 'csp-1',
    deviceId,
    name: 'CSP-01',
    type: ConsolePortType.RJ45,
    speed: 9600,
    description: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    vi.resetAllMocks();
    ActiveRecordRegistry.configureForTest({ consoleServerPort: mockDelegate, device: mockDevice }, () => ({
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
        await hydrate(['csp-1']);
        return page;
      });
      const query = { zoneId: 'zone-1', cabled: true };

      await expect(ConsoleServerPortRecord.listPaginated(query)).resolves.toBe(page);

      expect(list).toHaveBeenCalledWith(
        CONSOLE_SERVER_PORT_TABLE,
        query,
        expect.objectContaining({ searchableFields: ['name', 'description', 'device.name'] }),
        expect.any(Function),
      );
      expect(mockDelegate.findMany).toHaveBeenCalledWith({
        where: { id: { in: ['csp-1'] }, device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
    });
  });

  describe('findByIdOrThrow', () => {
    it('auto-scopes via parent device', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullPort);
      const found = await ConsoleServerPortRecord.findByIdOrThrow('csp-1');
      expect(found.data.id).toBe('csp-1');
      expect(mockDelegate.findFirst).toHaveBeenCalledWith({
        where: { id: 'csp-1', device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
    });

    it('throws NotFoundException for a foreign-supplier console server port', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(ConsoleServerPortRecord.findByIdOrThrow('missing')).rejects.toThrow(NotFoundException);
    });

    it('cross-tenant isolation: a console server port on a foreign-supplier device is invisible to the caller', async () => {
      const foreignPort = { ...fullPort };
      mockDelegate.findFirst.mockImplementation((args: { where: { device?: { supplierId?: string } } }) =>
        Promise.resolve(args.where.device?.supplierId === 'other-supplier' ? foreignPort : null),
      );

      await expect(ConsoleServerPortRecord.findByIdOrThrow('csp-1')).rejects.toThrow(NotFoundException);
      expect(mockDelegate.findFirst).toHaveBeenCalledWith({
        where: { id: 'csp-1', device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
    });
  });

  describe('createForDevice', () => {
    it('creates when the parent device is owned by the caller', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue(null);
      mockDelegate.create.mockResolvedValue(fullPort);

      await ConsoleServerPortRecord.createForDevice(deviceId, {
        name: 'CSP-01',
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
        ConsoleServerPortRecord.createForDevice(deviceId, { name: 'CSP-01', type: ConsolePortType.RJ45 }),
      ).rejects.toThrow(NotFoundException);
      expect(mockDelegate.create).not.toHaveBeenCalled();
    });

    it('rejects duplicate name on the same device', async () => {
      mockDevice.findUnique.mockResolvedValue({ id: deviceId });
      mockDelegate.findFirst.mockResolvedValue({ id: 'existing' });

      await expect(
        ConsoleServerPortRecord.createForDevice(deviceId, { name: 'CSP-01', type: ConsolePortType.RJ45 }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('updateById', () => {
    it('updates within the caller supplier scope (relation filter lands in update WHERE)', async () => {
      const device = { id: deviceId, name: 'console-01', role: 'Server' };
      mockDelegate.findFirst.mockResolvedValueOnce({ ...fullPort, device }).mockResolvedValueOnce(null);
      mockDelegate.update.mockResolvedValue({ ...fullPort, name: 'CSP-02', device });

      const result = await ConsoleServerPortRecord.updateById('csp-1', { name: 'CSP-02' });

      expect(mockDelegate.findFirst).toHaveBeenNthCalledWith(1, {
        where: { id: 'csp-1', device: { supplierId: supplierOrgId } },
        include: deviceInclude,
      });
      expect(mockDelegate.update).toHaveBeenCalledWith({
        where: { id: 'csp-1', device: { supplierId: supplierOrgId } },
        data: { name: 'CSP-02' },
        include: deviceInclude,
      });
      expect(result.data.name).toBe('CSP-02');
      expect(result.data.device).toEqual(device);
    });

    it('throws NotFoundException when the console server port is not visible to the caller', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(ConsoleServerPortRecord.updateById('csp-1', { name: 'x' })).rejects.toThrow(NotFoundException);
    });

    it('rejects update when new name conflicts on same device', async () => {
      mockDelegate.findFirst.mockResolvedValueOnce(fullPort).mockResolvedValueOnce({ id: 'other' });

      await expect(ConsoleServerPortRecord.updateById('csp-1', { name: 'CSP-02' })).rejects.toThrow(ConflictException);
      expect(mockDelegate.update).not.toHaveBeenCalled();
    });

    it('refreshes DB-bumped fields (e.g. updatedAt) on the record after save', async () => {
      const beforeUpdatedAt = new Date('2026-01-01T00:00:00Z');
      const afterUpdatedAt = new Date('2026-01-01T00:00:05Z');
      const before = { ...fullPort, updatedAt: beforeUpdatedAt };
      const after = { ...fullPort, name: 'CSP-02', updatedAt: afterUpdatedAt };

      mockDelegate.findFirst.mockResolvedValueOnce(before).mockResolvedValueOnce(null);
      mockDelegate.update.mockResolvedValue(after);

      const result = await ConsoleServerPortRecord.updateById('csp-1', { name: 'CSP-02' });

      expect(result.data.updatedAt).toEqual(afterUpdatedAt);
      expect(result.data.name).toBe('CSP-02');
    });
  });

  describe('deleteById', () => {
    const cableTermination = { findFirst: vi.fn() };

    beforeEach(() => {
      const client = { consoleServerPort: mockDelegate, device: mockDevice, cableTermination, $transaction: vi.fn() };
      client.$transaction.mockImplementation((run: (tx: typeof client) => Promise<unknown>) => run(client));
      ActiveRecordRegistry.configureForTest(client, () => ({
        organizationId: supplierOrgId,
        permissions: new Set(['dcim:read', 'dcim:create', 'dcim:update', 'dcim:delete']),
      }));
    });

    it('refuses to delete a cabled console server port and leaves it in place', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullPort);
      cableTermination.findFirst.mockResolvedValue({ id: 'ct-1' });

      await expect(ConsoleServerPortRecord.deleteById('csp-1')).rejects.toThrow(
        new ConflictException(CABLED_PORT_DELETE_MESSAGE),
      );

      expect(cableTermination.findFirst).toHaveBeenCalledWith({
        where: {
          terminationType: CableTerminationType.CONSOLE_SERVER_PORT,
          terminationId: { in: ['csp-1'] },
          cable: { deletedAt: null },
        },
        select: { id: true },
      });
      expect(mockDelegate.delete).not.toHaveBeenCalled();
    });
    it('deletes when the console server port is visible to the caller (relation filter lands in delete WHERE)', async () => {
      mockDelegate.findFirst.mockResolvedValue(fullPort);
      await ConsoleServerPortRecord.deleteById('csp-1');
      expect(mockDelegate.delete).toHaveBeenCalledWith({
        where: { id: 'csp-1', device: { supplierId: supplierOrgId } },
      });
    });

    it('throws NotFoundException when the console server port is not visible to the caller', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(ConsoleServerPortRecord.deleteById('missing')).rejects.toThrow(NotFoundException);
    });
  });

  it('createForDevice fails closed when no request context is bound', async () => {
    ActiveRecordRegistry.configureForTest({ consoleServerPort: mockDelegate, device: mockDevice }, null);
    await expect(
      ConsoleServerPortRecord.createForDevice(deviceId, { name: 'CSP-01', type: ConsolePortType.RJ45 }),
    ).rejects.toThrow(/Permission context required/);
  });
});
