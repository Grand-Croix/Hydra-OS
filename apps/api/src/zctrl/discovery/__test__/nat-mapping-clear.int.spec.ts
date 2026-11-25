// Proves against a live DB that a discovery run which probed public_ip unlinks the NAT outside rows it no longer derives.
// Needs DATABASE_URL with migrations applied; each case creates and removes its own org, devices and addresses.
import { PrismaPg } from '@prisma/adapter-pg';
import { TenantType } from '@repo/database';
import { randomUUID } from 'crypto';
import type { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyMutations } from '../apply-mutations';

const logger = {
  log: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
  verbose: vi.fn(),
} as unknown as LoggerService;

describe('discovery NAT link clearing (integration, live DB)', () => {
  let prisma: PrismaClient;
  const orgIds: string[] = [];
  const deviceIds: string[] = [];

  const seed = async () => {
    const org = await prisma.organization.create({
      data: { name: `nat-${randomUUID().slice(0, 8)}`, tenantType: TenantType.SupplyCustomer },
    });
    orgIds.push(org.id);
    const host = async (insideAddress: string) => {
      const device = await prisma.device.create({ data: { name: `nat-${randomUUID().slice(0, 8)}`, supplierId: org.id } });
      deviceIds.push(device.id);
      const iface = await prisma.interface.create({ data: { name: 'eno1', deviceId: device.id } });
      const inside = await prisma.ipAddress.create({
        data: { address: insideAddress, organizationId: org.id, interfaceId: iface.id },
      });
      return { deviceId: device.id, ifaceId: iface.id, insideId: inside.id };
    };
    const self = await host('10.0.0.5/24');
    const other = await host('10.0.0.6/24');
    const outside = (address: string, natInsideId: string, interfaceId?: string) =>
      prisma.ipAddress.create({ data: { address, organizationId: org.id, natInsideId, interfaceId } });
    return {
      self,
      stale: await outside('198.51.100.42', self.insideId),
      current: await outside('198.51.100.43', self.insideId),
      otherHost: await outside('198.51.100.44', other.insideId),
      attached: await outside('198.51.100.45', self.insideId, other.ifaceId),
    };
  };

  const natInsideOf = async (id: string) => (await prisma.ipAddress.findUniqueOrThrow({ where: { id } })).natInsideId;

  beforeAll(() => {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is required for this integration test');
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  });

  afterEach(async () => {
    await prisma.ipAddress.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.interface.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    orgIds.length = 0;
    deviceIds.length = 0;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('unlinks only the standalone outside rows this device no longer maps to', async () => {
    const { self, stale, current, otherHost, attached } = await seed();

    await applyMutations(
      prisma,
      self.deviceId,
      {
        upserts: {
          natMappings: [{ outsideAddress: '198.51.100.43', insideAddress: '10.0.0.5' }],
          natMappingsObserved: true,
        },
      },
      logger,
    );

    expect(await natInsideOf(stale.id)).toBeNull();
    expect(await natInsideOf(current.id)).toBe(self.insideId);
    expect(await natInsideOf(otherHost.id)).not.toBeNull();
    expect(await natInsideOf(attached.id)).toBe(self.insideId);
  });

  it('keeps every link when the run did not probe public_ip', async () => {
    const { self, stale, current } = await seed();

    await applyMutations(prisma, self.deviceId, { upserts: { natMappings: [] } }, logger);

    expect(await natInsideOf(stale.id)).toBe(self.insideId);
    expect(await natInsideOf(current.id)).toBe(self.insideId);
  });
});
