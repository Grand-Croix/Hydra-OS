// Proves the hub A/Z swap serializes on the parent circuit row: the FOR UPDATE lock is the transaction's
// first statement, and a circuit that is gone by then is a 404 rather than a mid-swap crash.
import { NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import { CircuitTerminationSide } from '@repo/database';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CircuitTerminationRecord } from '../circuit-termination.record';

describe('CircuitTerminationRecord.swapSides parent-circuit lock', () => {
  const base = {
    portSpeed: null,
    upstreamSpeed: null,
    xconnectId: null,
    description: null,
    circuitId: 'circuit-1',
    zoneId: null,
    providerNetworkId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const a = { ...base, id: 'ct-a', termSide: CircuitTerminationSide.A };
  const z = { ...base, id: 'ct-z', termSide: CircuitTerminationSide.Z };

  const circuitTermination = {
    findMany: vi.fn(),
    delete: vi.fn(),
    update: vi.fn(),
    create: vi.fn(),
  };
  const circuit = { findUnique: vi.fn() };
  const mockQueryRaw = vi.fn();
  const mockTransaction = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({ $queryRaw: mockQueryRaw, circuitTermination }),
    );
    ActiveRecordRegistry.configureForTest({ circuitTermination, circuit, $transaction: mockTransaction }, () => ({
      organizationId: 'org-1',
      permissions: new Set(['network:read', 'network:update']),
    }));
    circuit.findUnique.mockResolvedValue({ id: 'circuit-1' });
    mockQueryRaw.mockResolvedValue([{ id: 'circuit-1' }]);
    circuitTermination.findMany.mockResolvedValue([a, z]);
  });

  it('locks the parent circuit row before reading the sides a rival swap would also read', async () => {
    await CircuitTerminationRecord.swapSides('circuit-1');

    const [strings, ...values] = mockQueryRaw.mock.calls[0];
    expect(strings.join('?')).toMatch(/SELECT id FROM "Circuit" WHERE id = \?\s+FOR UPDATE/);
    expect(values).toEqual(['circuit-1']);
    expect(mockQueryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      circuitTermination.findMany.mock.invocationCallOrder[0],
    );
  });

  it('keeps the tenant reachability check ahead of the lock so a foreign circuit is never locked', async () => {
    circuit.findUnique.mockResolvedValue(null);

    await expect(CircuitTerminationRecord.swapSides('foreign-circuit')).rejects.toThrow(NotFoundException);

    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockQueryRaw).not.toHaveBeenCalled();
  });

  it('answers 404 when the lock finds no circuit, leaving every termination row untouched', async () => {
    mockQueryRaw.mockResolvedValue([]);

    await expect(CircuitTerminationRecord.swapSides('circuit-1')).rejects.toThrow(NotFoundException);

    expect(circuitTermination.findMany).not.toHaveBeenCalled();
    expect(circuitTermination.delete).not.toHaveBeenCalled();
    expect(circuitTermination.update).not.toHaveBeenCalled();
    expect(circuitTermination.create).not.toHaveBeenCalled();
  });
});
