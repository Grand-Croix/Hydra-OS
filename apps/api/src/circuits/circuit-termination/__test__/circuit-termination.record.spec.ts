import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import { CircuitTerminationSide, Prisma } from '@repo/database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CircuitTerminationRecord } from '../circuit-termination.record';

describe('CircuitTerminationRecord', () => {
  const mockDelegate = {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    count: vi.fn(),
  };
  const mockCircuitDelegate = { findUnique: vi.fn() };
  const mockZoneDelegate = { findUnique: vi.fn() };
  const mockProviderNetworkDelegate = { findUnique: vi.fn() };
  const mockTransaction = vi.fn();
  const mockQueryRaw = vi.fn();

  const orgId = 'org-1';

  const termination = {
    id: 'ct-1',
    termSide: CircuitTerminationSide.A,
    portSpeed: 1_000_000,
    upstreamSpeed: null,
    xconnectId: null,
    description: null,
    circuitId: 'circuit-1',
    zoneId: null,
    zone: null,
    providerNetworkId: null,
    providerNetwork: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockCableTerminationDelegate = { findFirst: vi.fn() };

  beforeEach(() => {
    vi.resetAllMocks();
    ActiveRecordRegistry.configureForTest(
      {
        circuitTermination: mockDelegate,
        circuit: mockCircuitDelegate,
        zone: mockZoneDelegate,
        providerNetwork: mockProviderNetworkDelegate,
        cableTermination: mockCableTerminationDelegate,
        $transaction: mockTransaction,
      },
      () => ({
        organizationId: orgId,
        permissions: new Set(['network:read', 'network:create', 'network:update', 'network:delete']),
      }),
    );
    mockTransaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) =>
      fn({ circuitTermination: mockDelegate, $queryRaw: mockQueryRaw }),
    );
  });

  afterEach(() => vi.resetAllMocks());

  describe('findInCircuitOrThrow', () => {
    it('scopes the lookup to the path circuit and the caller tenant', async () => {
      mockDelegate.findFirst.mockResolvedValue(termination);

      await CircuitTerminationRecord.findInCircuitOrThrow('circuit-1', 'ct-1');

      expect(mockDelegate.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'ct-1', circuitId: 'circuit-1', circuit: { organizationId: orgId } } }),
      );
    });

    it('throws NotFoundException for a termination of a sibling circuit', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(CircuitTerminationRecord.findInCircuitOrThrow('circuit-2', 'ct-1')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('createInCircuit', () => {
    it('creates under the path circuit with zone and region included', async () => {
      mockCircuitDelegate.findUnique.mockResolvedValue({ id: 'circuit-1' });
      mockZoneDelegate.findUnique.mockResolvedValue({ id: 'zone-1' });
      mockDelegate.create.mockResolvedValue({
        ...termination,
        zoneId: 'zone-1',
        zone: { id: 'zone-1', name: 'AMS1', region: { id: 'r-1', name: 'Europe' } },
      });

      const result = await CircuitTerminationRecord.createInCircuit('circuit-1', {
        termSide: CircuitTerminationSide.A,
        zoneId: 'zone-1',
      });

      expect(mockDelegate.create.mock.calls[0][0].data).toMatchObject({
        circuitId: 'circuit-1',
        termSide: CircuitTerminationSide.A,
        zoneId: 'zone-1',
        providerNetworkId: null,
      });
      expect(result.data.zone?.region?.name).toBe('Europe');
    });

    it('rejects a circuit owned by another tenant', async () => {
      mockCircuitDelegate.findUnique.mockResolvedValue(null);

      await expect(
        CircuitTerminationRecord.createInCircuit('foreign-circuit', { termSide: CircuitTerminationSide.A }),
      ).rejects.toThrow(NotFoundException);
      expect(mockCircuitDelegate.findUnique).toHaveBeenCalledWith({
        where: { id: 'foreign-circuit', organizationId: orgId },
        select: { id: true },
      });
      expect(mockDelegate.create).not.toHaveBeenCalled();
    });

    it('rejects a foreign-org or soft-deleted zone', async () => {
      mockCircuitDelegate.findUnique.mockResolvedValue({ id: 'circuit-1' });
      mockZoneDelegate.findUnique.mockResolvedValue(null);

      await expect(
        CircuitTerminationRecord.createInCircuit('circuit-1', {
          termSide: CircuitTerminationSide.A,
          zoneId: 'foreign-zone',
        }),
      ).rejects.toThrow(NotFoundException);
      expect(mockZoneDelegate.findUnique).toHaveBeenCalledWith({
        where: { id: 'foreign-zone', organizationId: orgId, deletedAt: null },
        select: { id: true },
      });
    });

    it('rejects a side that ends in a zone and on a provider network at once', async () => {
      mockCircuitDelegate.findUnique.mockResolvedValue({ id: 'circuit-1' });

      await expect(
        CircuitTerminationRecord.createInCircuit('circuit-1', {
          termSide: CircuitTerminationSide.Z,
          zoneId: 'zone-1',
          providerNetworkId: 'pn-1',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockDelegate.create).not.toHaveBeenCalled();
    });

    it('rejects an unknown provider network', async () => {
      mockCircuitDelegate.findUnique.mockResolvedValue({ id: 'circuit-1' });
      mockProviderNetworkDelegate.findUnique.mockResolvedValue(null);

      await expect(
        CircuitTerminationRecord.createInCircuit('circuit-1', {
          termSide: CircuitTerminationSide.Z,
          providerNetworkId: 'missing',
        }),
      ).rejects.toThrow(NotFoundException);
      expect(mockDelegate.create).not.toHaveBeenCalled();
    });

    it('maps a duplicate side to 409', async () => {
      mockCircuitDelegate.findUnique.mockResolvedValue({ id: 'circuit-1' });
      mockDelegate.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' }),
      );

      await expect(
        CircuitTerminationRecord.createInCircuit('circuit-1', { termSide: CircuitTerminationSide.A }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('updateInCircuit', () => {
    it('keeps the stored endpoint when the body leaves it out and pins the write to the tenant', async () => {
      mockDelegate.findFirst.mockResolvedValue({ ...termination, providerNetworkId: 'pn-1' });
      mockProviderNetworkDelegate.findUnique.mockResolvedValue({ id: 'pn-1' });
      mockDelegate.update.mockResolvedValue({ ...termination, portSpeed: 10_000_000, providerNetworkId: 'pn-1' });

      await CircuitTerminationRecord.updateInCircuit('circuit-1', 'ct-1', { portSpeed: 10_000_000 });

      const args = mockDelegate.update.mock.calls[0][0];
      expect(args.where).toMatchObject({ id: 'ct-1', circuit: { organizationId: orgId } });
      expect(args.data).toMatchObject({ portSpeed: 10_000_000, zoneId: null, providerNetworkId: 'pn-1' });
    });

    it('rejects a zone added to a side that already ends on a provider network', async () => {
      mockDelegate.findFirst.mockResolvedValue({ ...termination, providerNetworkId: 'pn-1' });

      await expect(CircuitTerminationRecord.updateInCircuit('circuit-1', 'ct-1', { zoneId: 'zone-1' })).rejects.toThrow(
        BadRequestException,
      );
      expect(mockDelegate.update).not.toHaveBeenCalled();
    });

    it('moves a side from a provider network to a zone when the body clears the network', async () => {
      mockDelegate.findFirst.mockResolvedValue({ ...termination, providerNetworkId: 'pn-1' });
      mockZoneDelegate.findUnique.mockResolvedValue({ id: 'zone-1' });
      mockDelegate.update.mockResolvedValue({ ...termination, zoneId: 'zone-1' });

      await CircuitTerminationRecord.updateInCircuit('circuit-1', 'ct-1', {
        zoneId: 'zone-1',
        providerNetworkId: null,
      });

      expect(mockDelegate.update.mock.calls[0][0].data).toMatchObject({ zoneId: 'zone-1', providerNetworkId: null });
    });

    it('refuses to move a cabled side onto a provider network', async () => {
      mockDelegate.findFirst.mockResolvedValue({ ...termination, zoneId: 'zone-1' });
      mockProviderNetworkDelegate.findUnique.mockResolvedValue({ id: 'pn-1' });
      mockCableTerminationDelegate.findFirst.mockResolvedValue({ id: 'end-1' });

      await expect(
        CircuitTerminationRecord.updateInCircuit('circuit-1', 'ct-1', { zoneId: null, providerNetworkId: 'pn-1' }),
      ).rejects.toThrow(BadRequestException);
      expect(mockDelegate.update).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when the termination belongs to another circuit', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(CircuitTerminationRecord.updateInCircuit('circuit-2', 'ct-1', { portSpeed: 1 })).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('deleteInCircuit', () => {
    it('pins the delete to the parent-circuit tenant filter', async () => {
      mockDelegate.findFirst.mockResolvedValue(termination);

      await CircuitTerminationRecord.deleteInCircuit('circuit-1', 'ct-1');

      expect(mockDelegate.delete).toHaveBeenCalledWith({
        where: { id: 'ct-1', circuit: { organizationId: orgId } },
      });
    });

    it('refuses to delete a side with a cable attached', async () => {
      mockDelegate.findFirst.mockResolvedValue(termination);
      mockCableTerminationDelegate.findFirst.mockResolvedValue({ id: 'end-1' });

      await expect(CircuitTerminationRecord.deleteInCircuit('circuit-1', 'ct-1')).rejects.toThrow(ConflictException);
      expect(mockCableTerminationDelegate.findFirst).toHaveBeenCalledWith({
        where: { terminationType: 'CIRCUIT_TERMINATION', terminationId: { in: ['ct-1'] }, cable: { deletedAt: null } },
        select: { id: true },
      });
      expect(mockDelegate.delete).not.toHaveBeenCalled();
    });

    it('throws NotFoundException for a foreign-tenant termination', async () => {
      mockDelegate.findFirst.mockResolvedValue(null);
      await expect(CircuitTerminationRecord.deleteInCircuit('circuit-1', 'ct-1')).rejects.toThrow(NotFoundException);
      expect(mockDelegate.delete).not.toHaveBeenCalled();
    });
  });

  describe('swapSides', () => {
    const z = {
      ...termination,
      id: 'ct-2',
      termSide: CircuitTerminationSide.Z,
      providerNetworkId: 'pn-1',
      xconnectId: 'XC-9',
    };

    beforeEach(() => {
      mockQueryRaw.mockResolvedValue([{ id: 'circuit-1' }]);
    });

    it('swaps both sides and keeps each termination id', async () => {
      mockCircuitDelegate.findUnique.mockResolvedValue({ id: 'circuit-1' });
      mockDelegate.findMany.mockResolvedValue([
        { ...termination, zone: undefined, providerNetwork: undefined },
        { ...z, zone: undefined, providerNetwork: undefined },
      ]);

      await CircuitTerminationRecord.swapSides('circuit-1');

      expect(mockDelegate.delete).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'ct-2' } }));
      expect(mockDelegate.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'ct-1' }, data: { termSide: CircuitTerminationSide.Z } }),
      );
      expect(mockDelegate.create.mock.calls[0][0].data).toMatchObject({
        id: 'ct-2',
        termSide: CircuitTerminationSide.A,
        providerNetworkId: 'pn-1',
        xconnectId: 'XC-9',
      });
      const order = [
        mockDelegate.delete.mock.invocationCallOrder[0],
        mockDelegate.update.mock.invocationCallOrder[0],
        mockDelegate.create.mock.invocationCallOrder[0],
      ];
      expect(order).toEqual([...order].sort((x, y) => x - y));
    });

    it('rejects a circuit with only one termination with 409 and leaves it untouched', async () => {
      mockCircuitDelegate.findUnique.mockResolvedValue({ id: 'circuit-1' });
      mockDelegate.findMany.mockResolvedValue([termination]);

      await expect(CircuitTerminationRecord.swapSides('circuit-1')).rejects.toThrow(ConflictException);
      expect(mockDelegate.update).not.toHaveBeenCalled();
      expect(mockDelegate.delete).not.toHaveBeenCalled();
      expect(mockDelegate.create).not.toHaveBeenCalled();
    });

    it('rejects a circuit with no terminations with 409', async () => {
      mockCircuitDelegate.findUnique.mockResolvedValue({ id: 'circuit-1' });
      mockDelegate.findMany.mockResolvedValue([]);

      await expect(CircuitTerminationRecord.swapSides('circuit-1')).rejects.toThrow(ConflictException);
    });

    it('rejects a circuit owned by another tenant before touching any row', async () => {
      mockCircuitDelegate.findUnique.mockResolvedValue(null);

      await expect(CircuitTerminationRecord.swapSides('foreign-circuit')).rejects.toThrow(NotFoundException);
      expect(mockTransaction).not.toHaveBeenCalled();
    });
  });
});
