import { Test } from '@nestjs/testing';
import { createPrismaClientOptions } from '@repo/database';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DnsRecordDerivationService } from '../dns-record-derivation.service';

const connectionString = process.env.DATABASE_URL;

const ORG_ID = randomUUID();
const ZONE_ID = randomUUID();
const RUN = ZONE_ID.slice(0, 8);
const NAT_ROLE_SLUG = 'nat';

const DOMAIN = {
  live: randomUUID(),
  deletedPrefix: randomUUID(),
  natPrefix: randomUUID(),
  operatorEmpty: randomUUID(),
  deletedPrefixWithManual: randomUUID(),
};

let prisma: PrismaClient;
let service: DnsRecordDerivationService;
const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), verbose: vi.fn() };

async function insertPrefix(cidr: string, opts: { roleId?: string; deleted?: boolean } = {}): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO "Prefix" ("id", "prefix", "organizationId", "zoneId", "prefixRoleId", "deletedAt", "updatedAt")
    VALUES (gen_random_uuid(), ${cidr}::cidr, ${ORG_ID}, ${ZONE_ID}, ${opts.roleId ?? null}, ${opts.deleted ? new Date() : null}, now())
  `;
}

beforeAll(async () => {
  if (!connectionString) return;

  prisma = new PrismaClient(createPrismaClientOptions({ connectionString }));
  await prisma.$connect();
  await prisma.organization.create({
    data: { id: ORG_ID, name: `dns-orphan-int-org-${RUN}`, tenantType: 'SupplyCustomer' },
  });
  // boss defaults dnsEnabled to false (the source repo defaults true) and derivation skips DNS-disabled zones
  await prisma.zone.create({
    data: { id: ZONE_ID, name: `dns-orphan-int-zone-${RUN}`, organizationId: ORG_ID, dnsEnabled: true },
  });

  // the global nat role is shared with other specs running in parallel, so it is upserted and never deleted
  const natRole = await prisma.ipamPrefixVlanRole.upsert({
    where: { slug: NAT_ROLE_SLUG },
    update: {},
    create: { name: 'NAT', slug: NAT_ROLE_SLUG },
  });

  await insertPrefix('172.16.8.0/22');
  await insertPrefix('203.0.113.64/26', { roleId: natRole.id });
  await insertPrefix('10.250.250.0/24', { deleted: true });
  await insertPrefix('10.254.77.0/24', { deleted: true });

  await prisma.dnsDomain.createMany({
    data: [
      { id: DOMAIN.live, zoneId: ZONE_ID, name: '16.172.in-addr.arpa', type: 'REVERSE' },
      { id: DOMAIN.deletedPrefix, zoneId: ZONE_ID, name: '250.250.10.in-addr.arpa', type: 'REVERSE' },
      { id: DOMAIN.natPrefix, zoneId: ZONE_ID, name: '113.0.203.in-addr.arpa', type: 'REVERSE' },
      { id: DOMAIN.operatorEmpty, zoneId: ZONE_ID, name: '9.9.10.in-addr.arpa', type: 'REVERSE' },
      { id: DOMAIN.deletedPrefixWithManual, zoneId: ZONE_ID, name: '77.254.10.in-addr.arpa', type: 'REVERSE' },
    ],
  });
  await prisma.dnsRecord.create({
    data: {
      domainId: DOMAIN.deletedPrefixWithManual,
      name: '5',
      type: 'PTR',
      value: 'operator.lan',
      source: 'MANUAL',
    },
  });

  const moduleRef = await Test.createTestingModule({
    providers: [
      DnsRecordDerivationService,
      { provide: PrismaClient, useValue: prisma },
      { provide: `LoggerService${DnsRecordDerivationService.name}`, useValue: logger },
    ],
  }).compile();
  service = moduleRef.get(DnsRecordDerivationService);
}, 60_000);

afterAll(async () => {
  if (!connectionString) return;

  const domains = await prisma.dnsDomain.findMany({ where: { zoneId: ZONE_ID }, select: { id: true } });
  await prisma.dnsRecord.deleteMany({ where: { domainId: { in: domains.map((d) => d.id) } } });
  await prisma.dnsDomain.deleteMany({ where: { zoneId: ZONE_ID } });
  await prisma.$executeRaw`DELETE FROM "Prefix" WHERE "zoneId" = ${ZONE_ID}`;
  await prisma.zone.deleteMany({ where: { id: ZONE_ID } });
  await prisma.organization.deleteMany({ where: { id: ORG_ID } });
  await prisma.$disconnect();
}, 60_000);

describe.skipIf(!connectionString)('DnsRecordDerivationService orphan reverse domains against a real database', () => {
  it('retires empty reverse domains of deleted and nat prefixes and keeps live, manual and operator domains', async () => {
    await service.deriveForZone(ZONE_ID);

    expect(logger.error).not.toHaveBeenCalled();
    const domains = await prisma.dnsDomain.findMany({
      where: { zoneId: ZONE_ID, type: 'REVERSE' },
      select: { id: true, deletedAt: true },
    });
    const retired = new Set(domains.filter((d) => d.deletedAt).map((d) => d.id));

    expect(retired.has(DOMAIN.deletedPrefix)).toBe(true);
    expect(retired.has(DOMAIN.natPrefix)).toBe(true);
    expect(retired.has(DOMAIN.live)).toBe(false);
    expect(retired.has(DOMAIN.operatorEmpty)).toBe(false);
    expect(retired.has(DOMAIN.deletedPrefixWithManual)).toBe(false);
  });

  it('re-retires a revived orphan reverse domain on the next derivation', async () => {
    await prisma.dnsDomain.update({ where: { id: DOMAIN.deletedPrefix }, data: { deletedAt: null } });

    await service.deriveForZone(ZONE_ID);

    const domain = await prisma.dnsDomain.findUnique({ where: { id: DOMAIN.deletedPrefix } });
    expect(domain?.deletedAt).not.toBeNull();
  });
});
