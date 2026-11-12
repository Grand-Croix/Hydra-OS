import type { PrismaClient } from '@repo/database';
import { describe, expect, it, vi } from 'vitest';
import { ipAddressReferences } from '../ip-address-references.query';

const IP = { id: 'ip-1', address: '10.100.0.10/16', organizationId: 'org-1', vrfId: 'vrf-1' };

function buildClient(rows: { prefixes?: unknown[]; devices?: unknown[]; deployments?: unknown[] }) {
  const client = {
    $queryRaw: vi.fn().mockResolvedValue(rows.prefixes ?? []),
    device: { findMany: vi.fn().mockResolvedValue(rows.devices ?? []) },
    deployment: { findMany: vi.fn().mockResolvedValue(rows.deployments ?? []) },
  };
  return client as unknown as Pick<PrismaClient, '$queryRaw' | 'device' | 'deployment'>;
}

describe('ipAddressReferences', () => {
  it('lists parent prefixes most specific first with their zone', async () => {
    const client = buildClient({
      prefixes: [
        { id: 'p-24', prefix: '10.100.0.0/24', status: 'ACTIVE', zoneId: 'zone-1', zoneName: 'phx-1' },
        { id: 'p-16', prefix: '10.100.0.0/16', status: 'CONTAINER', zoneId: null, zoneName: null },
      ],
    });

    const { parentPrefixes } = await ipAddressReferences(client, IP);

    expect(parentPrefixes).toEqual([
      { id: 'p-24', prefix: '10.100.0.0/24', status: 'ACTIVE', zone: { id: 'zone-1', name: 'phx-1' } },
      { id: 'p-16', prefix: '10.100.0.0/16', status: 'CONTAINER', zone: null },
    ]);
  });

  it('names every primary slot a device fills with the address', async () => {
    const client = buildClient({
      devices: [
        { id: 'dev-1', name: 'gpu-01', role: 'Server', primaryIp4Id: 'ip-1', primaryIp6Id: null, oobIpId: 'ip-1' },
      ],
    });

    const { primaryForDevices } = await ipAddressReferences(client, IP);

    expect(primaryForDevices).toEqual([
      { device: { id: 'dev-1', name: 'gpu-01', role: 'Server' }, slots: ['primaryIp4', 'oobIp'] },
    ]);
  });

  it('marks whether a deployment holds the address as its public or private ip', async () => {
    const server = { device: { id: 'dev-1', name: 'gpu-01', role: 'Server' } };
    const customer = { id: 'org-9', name: 'Acme' };
    const startDate = new Date('2026-01-01T00:00:00Z');
    const client = buildClient({
      deployments: [
        { id: 'dep-1', nickname: 'a', startDate, endDate: null, publicIpAddressId: 'ip-1', customer, server },
        { id: 'dep-2', nickname: 'b', startDate, endDate: null, publicIpAddressId: 'ip-7', customer, server },
      ],
    });

    const { deployments } = await ipAddressReferences(client, IP);

    expect(deployments.map((row) => [row.id, row.side, row.server.name])).toEqual([
      ['dep-1', 'public', 'gpu-01'],
      ['dep-2', 'private', 'gpu-01'],
    ]);
  });
});
