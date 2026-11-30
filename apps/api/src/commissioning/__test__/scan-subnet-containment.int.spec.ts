// Proves a scan subnet override is confined to the zone's live MANAGEMENT prefixes, against real migrated Postgres.
// One org owns two zones; the scan fan-out and Redis are recorded stubs.
import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createPrismaClient, type PrismaClient as ImportedPrismaClient } from '@repo/database';
import { ContextService } from 'src/common/context/context.service';
import { REDIS_CLIENT } from 'src/common/redis';
import { PrismaClient } from 'src/prisma/prisma.client';
import { ZctrlNetworkScanService } from 'src/zctrl/lifecycle/network-scan.service';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFreshDatabase, type FreshDatabase } from '../../__test__/fresh-database';
import { CommissioningService } from '../commissioning.service';

describe('scan subnet override containment (real migrated Postgres)', () => {
  let database: FreshDatabase | undefined;
  let prisma: ImportedPrismaClient;
  let service: CommissioningService;
  let zoneId: string;

  const startScan = vi.fn(async () => ({ success: true, planId: 'scan-plan' }));
  const redisSet = vi.fn(async () => 'OK');

  const insertPrefix = (
    organizationId: string,
    zone: string,
    cidr: string,
    role: 'MANAGEMENT' | 'PRIMARY',
    deleted = false,
  ) => prisma.$executeRaw`
    INSERT INTO "Prefix" (id, prefix, role, "organizationId", "zoneId", "deletedAt", "updatedAt")
    VALUES (gen_random_uuid()::text, ${cidr}::cidr, ${role}::"IpamRole", ${organizationId}, ${zone}, ${deleted ? new Date() : null}, now())
  `;

  beforeAll(async () => {
    database = await createFreshDatabase('hydraos_scan_containment');
    prisma = createPrismaClient({ connectionString: database.url });

    const org = await prisma.organization.create({ data: { name: 'scan-org', tenantType: 'SupplyCustomer' } });
    const zone = await prisma.zone.create({ data: { name: 'scan-zone', organizationId: org.id } });
    const otherZone = await prisma.zone.create({ data: { name: 'scan-other-zone', organizationId: org.id } });
    zoneId = zone.id;

    await insertPrefix(org.id, zone.id, '10.66.0.0/24', 'MANAGEMENT');
    await insertPrefix(org.id, zone.id, '10.67.0.0/24', 'PRIMARY');
    await insertPrefix(org.id, zone.id, '10.68.0.0/24', 'MANAGEMENT', true);
    await insertPrefix(org.id, otherZone.id, '10.69.0.0/24', 'MANAGEMENT');

    const moduleRef = await Test.createTestingModule({
      providers: [
        CommissioningService,
        { provide: PrismaClient, useValue: prisma },
        { provide: ContextService, useValue: { organizationId: org.id, requirePermission: vi.fn() } },
        { provide: ZctrlNetworkScanService, useValue: { startScan } },
        { provide: REDIS_CLIENT, useValue: { set: redisSet } },
      ],
    })
      .useMocker(() => ({}))
      .compile();
    service = moduleRef.get(CommissioningService);
  }, 180_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.drop();
  });

  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['the MANAGEMENT prefix itself', '10.66.0.0/24', '10.66.0.0/24'],
    ['a narrower subnet inside it', '10.66.0.64/26', '10.66.0.64/26'],
    ['a host-bit CIDR inside it', '10.66.0.130/25', '10.66.0.128/25'],
  ])('scans %s', async (_label, override, normalized) => {
    const result = await service.scanZoneManagementSubnets(zoneId, [override]);

    expect(result.subnets).toEqual([normalized]);
    expect(startScan).toHaveBeenCalledExactlyOnceWith(zoneId, normalized);
    expect(redisSet).toHaveBeenCalledOnce();
  });

  it.each([
    ['a subnet unrelated to the zone', '192.0.2.0/24'],
    ['a supernet of the MANAGEMENT prefix', '10.66.0.0/23'],
    ['a non-MANAGEMENT prefix of the zone', '10.67.0.0/24'],
    ['a deleted MANAGEMENT prefix of the zone', '10.68.0.0/24'],
    ['a MANAGEMENT prefix of another zone', '10.69.0.0/24'],
  ])('rejects %s', async (_label, override) => {
    await expect(service.scanZoneManagementSubnets(zoneId, [override])).rejects.toBeInstanceOf(BadRequestException);

    expect(startScan).not.toHaveBeenCalled();
    expect(redisSet).not.toHaveBeenCalled();
  });

  it('starts no scan when one subnet of a mixed list is outside the zone', async () => {
    await expect(
      service.scanZoneManagementSubnets(zoneId, ['10.66.0.0/24', '10.69.0.0/24']),
    ).rejects.toThrow(/10\.69\.0\.0\/24/);

    expect(startScan).not.toHaveBeenCalled();
    expect(redisSet).not.toHaveBeenCalled();
  });

  it('still scans every live MANAGEMENT prefix of the zone when no override is given', async () => {
    const result = await service.scanZoneManagementSubnets(zoneId);

    expect(result.subnets).toEqual(['10.66.0.0/24']);
  });
});
