import type { IpAddressDetail, PrefixStatus } from '@repo/api-client';
import type { PrismaClient } from '@repo/database';

export type IpAddressReferences = Pick<IpAddressDetail, 'parentPrefixes' | 'primaryForDevices' | 'deployments'>;

const PRIMARY_IP_SLOTS = ['primaryIp4', 'primaryIp6', 'oobIp'] as const;

interface ParentPrefixRow {
  id: string;
  prefix: string;
  status: PrefixStatus;
  zoneId: string | null;
  zoneName: string | null;
}

/** The prefixes, devices and deployments that point at one IP address, for its detail page. */
export async function ipAddressReferences(
  client: Pick<PrismaClient, '$queryRaw' | 'device' | 'deployment'>,
  ip: { id: string; address: string; organizationId: string; vrfId: string | null },
): Promise<IpAddressReferences> {
  const [parentPrefixes, devices, deployments] = await Promise.all([
    client.$queryRaw<ParentPrefixRow[]>`
      SELECT p.id, p.prefix::text AS prefix, p.status, z.id AS "zoneId", z.name AS "zoneName"
      FROM "Prefix" p
      LEFT JOIN "Zone" z ON z.id = p."zoneId"
      WHERE p."organizationId" = ${ip.organizationId}
        AND p."deletedAt" IS NULL
        AND p."vrfId" IS NOT DISTINCT FROM ${ip.vrfId}
        AND p.prefix >>= ${ip.address}::inet
      ORDER BY masklen(p.prefix) DESC
    `,
    client.device.findMany({
      where: { deletedAt: null, OR: [{ primaryIp4Id: ip.id }, { primaryIp6Id: ip.id }, { oobIpId: ip.id }] },
      select: { id: true, name: true, role: true, primaryIp4Id: true, primaryIp6Id: true, oobIpId: true },
      orderBy: { name: 'asc' },
    }),
    client.deployment.findMany({
      where: { OR: [{ publicIpAddressId: ip.id }, { privateIpAddressId: ip.id }] },
      select: {
        id: true,
        nickname: true,
        startDate: true,
        endDate: true,
        publicIpAddressId: true,
        customer: { select: { id: true, name: true } },
        server: { select: { device: { select: { id: true, name: true, role: true } } } },
      },
      orderBy: { startDate: 'desc' },
    }),
  ]);
  return {
    parentPrefixes: parentPrefixes.map(({ zoneId, zoneName, ...prefix }) => ({
      ...prefix,
      zone: zoneId ? { id: zoneId, name: zoneName ?? '' } : null,
    })),
    primaryForDevices: devices.map(({ primaryIp4Id, primaryIp6Id, oobIpId, ...device }) => {
      const slotIds = { primaryIp4: primaryIp4Id, primaryIp6: primaryIp6Id, oobIp: oobIpId };
      return { device, slots: PRIMARY_IP_SLOTS.filter((slot) => slotIds[slot] === ip.id) };
    }),
    deployments: deployments.map(({ publicIpAddressId, server, ...deployment }) => ({
      ...deployment,
      side: publicIpAddressId === ip.id ? 'public' : 'private',
      server: server.device,
    })),
  };
}
