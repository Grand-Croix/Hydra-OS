// Live-DB proof that the gateway unique index keeps one row per prefix, IP and VRF and surfaces as a named 409.
// Needs DATABASE_URL at a migrated database; skipped otherwise.
import { ConflictException } from '@nestjs/common';
import { createPrismaClientOptions } from '@repo/database';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GatewayRepository } from '../gateway.repository';

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)('GatewayRepository uniqueness (integration, live DB)', () => {
  let prisma: PrismaClient;
  let repo: GatewayRepository;
  let organizationId: string;
  let vrfA: string;
  let vrfB: string;
  let prefixId: string;
  let ip1: string;
  let ip2: string;
  let vrfAIp1: string;
  let noVrfIp2: string;

  beforeAll(async () => {
    prisma = new PrismaClient(createPrismaClientOptions({ connectionString: connectionString! }));
    repo = new GatewayRepository(prisma);
    organizationId = (
      await prisma.organization.create({
        data: { name: `it-gateway-unique-${randomUUID()}`, tenantType: 'SupplyCustomer' },
      })
    ).id;
    vrfA = (await prisma.vrf.create({ data: { name: `vrf-a-${randomUUID().slice(0, 8)}`, organizationId } })).id;
    vrfB = (await prisma.vrf.create({ data: { name: `vrf-b-${randomUUID().slice(0, 8)}`, organizationId } })).id;
    prefixId = randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO "Prefix" ("id", "prefix", "organizationId", "updatedAt") VALUES ($1, '10.253.0.0/24'::cidr, $2, now())`,
      prefixId,
      organizationId,
    );
    ip1 = (await prisma.ipAddress.create({ data: { address: '10.253.0.1/24', organizationId } })).id;
    ip2 = (await prisma.ipAddress.create({ data: { address: '10.253.0.2/24', organizationId } })).id;
  });

  afterAll(async () => {
    await prisma.gateway.deleteMany({ where: { prefixId } });
    await prisma.ipAddress.deleteMany({ where: { id: { in: [ip1, ip2] } } });
    await prisma.$executeRawUnsafe(`DELETE FROM "Prefix" WHERE "id" = $1`, prefixId);
    await prisma.vrf.deleteMany({ where: { id: { in: [vrfA, vrfB] } } });
    await prisma.organization.delete({ where: { id: organizationId } });
    await prisma.$disconnect();
  });

  it('keeps one gateway per prefix, IP and VRF, treating no VRF as one VRF', async () => {
    await repo.create({ prefixId, gatewayIpId: ip1 }, null);
    vrfAIp1 = (await repo.create({ prefixId, gatewayIpId: ip1, vrfId: vrfA }, null)).id;
    noVrfIp2 = (await repo.create({ prefixId, gatewayIpId: ip2 }, null)).id;

    const noVrfDuplicate = repo.create({ prefixId, gatewayIpId: ip1, vrfId: null }, null);
    await expect(noVrfDuplicate).rejects.toThrow(ConflictException);
    await expect(noVrfDuplicate).rejects.toThrow(
      `Prefix ${prefixId} already has a gateway for IP address ${ip1} with no VRF`,
    );
    await expect(repo.create({ prefixId, gatewayIpId: ip1, vrfId: vrfA }, null)).rejects.toThrow(
      `Prefix ${prefixId} already has a gateway for IP address ${ip1} in VRF ${vrfA}`,
    );
  });

  it('lets exactly one of two racing creates through', async () => {
    const results = await Promise.allSettled([
      repo.create({ prefixId, gatewayIpId: ip2, vrfId: vrfB }, null),
      repo.create({ prefixId, gatewayIpId: ip2, vrfId: vrfB }, null),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const reasons = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
    expect(reasons[0]).toBeInstanceOf(ConflictException);
    expect(await prisma.gateway.count({ where: { prefixId, gatewayIpId: ip2, vrfId: vrfB } })).toBe(1);
  });

  it('rejects an update onto a taken key but saves an update of its own row', async () => {
    const taken = `Prefix ${prefixId} already has a gateway for IP address ${ip1} with no VRF`;

    await expect(repo.update(noVrfIp2, { gatewayIpId: ip1 }, null)).rejects.toThrow(taken);
    await expect(repo.update(vrfAIp1, { vrfId: null }, null)).rejects.toThrow(taken);
    await expect(repo.update(noVrfIp2, { routingPriority: 10 }, null)).resolves.toMatchObject({
      id: noVrfIp2,
      routingPriority: 10,
    });
  });
});
