// Live-DB proof that the DHCP serving-address query still finds a Bridge-role device's NIC IPs.
// Its device-role filter is a stored enum literal ('Bridge'), so a rename to the product name returns
// zero rows and VRRP silently binds nothing. Needs DATABASE_URL at a migrated database; skipped otherwise.
import { createPrismaClientOptions, DeviceRole, DeviceStatus } from '@repo/database';
import { randomUUID } from 'node:crypto';
import { DesignationOperatorPolicy } from 'src/common/authz/operator-policy';
import { ContextService } from 'src/common/context/context.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrefixRepository } from '../prefix.repository';

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)(
  'PrefixRepository.loadDhcpServingAddresses device role (integration, live DB)',
  () => {
    let prisma: PrismaClient;
    let contextService: ContextService;
    let repo: PrefixRepository;
    let organizationId: string;
    let zoneId: string;
    let zctrlIp: string;
    let serverIp: string;

    const seed = async (role: DeviceRole, name: string, address: string): Promise<string> => {
      const device = await prisma.device.create({
        data: {
          name,
          role,
          status: DeviceStatus.ACTIVE,
          supplierId: organizationId,
          zoneId,
          interfaces: { create: { name: 'eth0', enabled: true } },
        },
        select: { id: true, interfaces: { select: { id: true } } },
      });
      const ip = await prisma.ipAddress.create({
        data: { address, organizationId, interfaceId: device.interfaces[0]!.id },
      });
      return ip.id;
    };

    beforeAll(async () => {
      prisma = new PrismaClient(createPrismaClientOptions({ connectionString: connectionString! }));
      contextService = new ContextService(new DesignationOperatorPolicy());
      repo = new PrefixRepository(prisma, contextService);

      const run = randomUUID().slice(0, 8);
      organizationId = (
        await prisma.organization.create({ data: { name: `it-vrrp-role-${run}`, tenantType: 'SupplyCustomer' } })
      ).id;
      zoneId = (await prisma.zone.create({ data: { name: `it-vrrp-role-${run}`, organizationId } })).id;
      zctrlIp = await seed(DeviceRole.Bridge, `it-vrrp-role-${run}-zctrl`, '10.254.7.10/24');
      serverIp = await seed(DeviceRole.Server, `it-vrrp-role-${run}-server`, '10.254.7.11/24');
    }, 60_000);

    afterAll(async () => {
      // Guarded: vitest runs afterAll even when beforeAll throws, and Prisma drops an undefined
      // filter, so an unset id here would turn each delete into a full-table wipe.
      if (organizationId) {
        await prisma?.ipAddress.deleteMany({ where: { organizationId } });
        await prisma?.interface.deleteMany({ where: { device: { supplierId: organizationId } } });
        await prisma?.device.deleteMany({ where: { supplierId: organizationId } });
      }
      // Zone before Organization: Zone.organizationId is ON DELETE RESTRICT.
      if (zoneId) await prisma?.zone.deleteMany({ where: { id: zoneId } });
      if (organizationId) await prisma?.organization.deleteMany({ where: { id: organizationId } });
      await prisma?.$disconnect();
    }, 60_000);

    it('returns the Bridge-role device NIC IP and no Server-role IP for the same prefix', async () => {
      const result = await contextService.runAsSystem(organizationId, () =>
        repo.loadDhcpServingAddresses({
          vrrpVipId: null,
          zoneId,
          vrfId: null,
          cidr: '10.254.7.0/24',
        }),
      );

      expect(result.vipAddress).toBeNull();
      expect(result.zctrlIps).toEqual(['10.254.7.10']);
      expect(result.zctrlIps).not.toContain('10.254.7.11');
      // Both rows exist in the DB, so the query's role filter is what excluded the Server one.
      const seeded = await prisma.ipAddress.count({ where: { id: { in: [zctrlIp, serverIp] } } });
      expect(seeded).toBe(2);
    });
  },
);
