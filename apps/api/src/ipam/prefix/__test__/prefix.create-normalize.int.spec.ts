// Proves prefix create stores the network address of a host-bit CIDR and reports a duplicate before an overlap,
// against a real Postgres. Needs DATABASE_URL with migrations applied.
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createPrismaClient, type PrismaClient as ImportedPrismaClient } from '@repo/database';
import { TagAssignmentRepository } from '@repo/tags';
import { randomUUID } from 'node:crypto';
import { DesignationOperatorPolicy } from 'src/common/authz/operator-policy';
import { ContextService } from 'src/common/context/context.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { DhcpConfigPublisherService } from 'src/zctrl/dhcp/dhcp-config-publisher.service';
import { DhcpConfigRedisWriterService } from 'src/zctrl/dhcp/dhcp-config-redis-writer.service';
import { DhcpDerivationService } from 'src/zctrl/dhcp/dhcp-derivation.service';
import { DhcpLeaseReaderService } from 'src/zctrl/dhcp/dhcp-lease-reader.service';
import { DnsConfigPublisherService } from 'src/zctrl/dns/dns-config-publisher.service';
import { VrrpRedisWriterService } from 'src/zctrl/vrrp/vrrp-redis-writer.service';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GatewayRepository } from '../../gateway/gateway.repository';
import { PrefixRepository } from '../prefix.repository';
import { PrefixService } from '../prefix.service';

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)('prefix create normalizes the CIDR (integration, live DB)', () => {
  const orgId = randomUUID();
  const contextService = new ContextService(new DesignationOperatorPolicy());
  let prisma: ImportedPrismaClient;
  let service: PrefixService;
  let repository: PrefixRepository;
  let vrfId: string;

  const create = (prefix: string) => contextService.runAsSystem(orgId, () => service.createPrefix({ prefix, vrfId }));

  async function storedPrefix(id: string): Promise<string | undefined> {
    const rows = await prisma.$queryRaw<Array<{ prefix: string }>>`
      SELECT prefix::text AS prefix FROM "Prefix" WHERE id = ${id}
    `;
    return rows[0]?.prefix;
  }

  beforeAll(async () => {
    prisma = createPrismaClient({ connectionString: connectionString! });
    await prisma.organization.create({
      data: { id: orgId, name: `prefix-create-normalize-${orgId}`, tenantType: 'SupplyCustomer' },
    });
    vrfId = (await prisma.vrf.create({ data: { name: `prefix-create-normalize-${orgId}`, organizationId: orgId } })).id;

    const moduleRef = await Test.createTestingModule({
      providers: [
        PrefixService,
        PrefixRepository,
        GatewayRepository,
        { provide: PrismaClient, useValue: prisma },
        { provide: ContextService, useValue: contextService },
        { provide: VrrpRedisWriterService, useValue: {} },
        { provide: DhcpConfigRedisWriterService, useValue: {} },
        { provide: DhcpConfigPublisherService, useValue: {} },
        { provide: DhcpLeaseReaderService, useValue: {} },
        { provide: DhcpDerivationService, useValue: {} },
        { provide: DnsConfigPublisherService, useValue: {} },
        { provide: TagAssignmentRepository, useValue: {} },
        { provide: `LoggerService${PrefixService.name}`, useValue: { log: vi.fn(), warn: vi.fn(), error: vi.fn() } },
      ],
    }).compile();
    service = moduleRef.get(PrefixService);
    repository = moduleRef.get(PrefixRepository);
  }, 60_000);

  afterAll(async () => {
    await prisma.$executeRaw`
      DELETE FROM "Changelog" c
      USING "Prefix" p
      WHERE c."tableName" = 'Prefix' AND c.pk::text = p.id AND p."organizationId" = ${orgId}
    `;
    await prisma.$executeRaw`DELETE FROM "Prefix" WHERE "organizationId" = ${orgId}`;
    await prisma.vrf.deleteMany({ where: { organizationId: orgId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.$disconnect();
  }, 60_000);

  it.each([
    ['10.220.0.1/24', '10.220.0.0/24'],
    ['192.168.50.1/26', '192.168.50.0/26'],
    ['fd00:220::1/64', 'fd00:220::/64'],
  ])('creates %s with its host bits cleared, as %s', async (input, network) => {
    const created = await create(input);

    expect(created.prefix).toBe(network);
    expect(await storedPrefix(created.id)).toBe(network);
  });

  it('takes classful shorthand', async () => {
    const created = await create('172.20.5');

    expect(await storedPrefix(created.id)).toBe('172.20.5.0/24');
    expect(await repository.normalizePrefix('10')).toBe('10.0.0.0/8');
    expect(await repository.normalizePrefix('192.168/24')).toBe('192.168.0.0/24');
  });

  it.each(['not-a-cidr', '10.0.0.0/33', '10.0.0.256/24', '10.0.0.0/24/8'])('rejects %s with a 400', async (input) => {
    await expect(create(input)).rejects.toThrow(new BadRequestException('Invalid CIDR prefix'));
  });

  it('applies the /0 guard to the normalized prefix', async () => {
    await expect(create('0.0.0.1/0')).rejects.toThrow(new BadRequestException('Prefix cannot have a /0 mask'));
  });

  it('reports an exact duplicate, with or without host bits, as a duplicate rather than an overlap', async () => {
    await create('10.230.0.0/24');

    for (const duplicate of ['10.230.0.0/24', '10.230.0.1/24']) {
      await expect(create(duplicate)).rejects.toThrow(new ConflictException('Prefix already exists in this VRF'));
    }
    await expect(create('10.230.0.128/25')).rejects.toThrow(
      new ConflictException('Prefix overlaps existing prefix 10.230.0.0/24'),
    );
  });
});
