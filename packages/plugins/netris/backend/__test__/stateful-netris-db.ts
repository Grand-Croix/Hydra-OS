import type { AllocateIpParams } from '@repo/ipam';
import { vi } from 'vitest';

export interface FakeIp {
  id: string;
  address: string;
  prefixId: string;
  organizationId: string;
  interfaceId: string | null;
  natInsideId: string | null;
  deletedAt: Date | null;
}

interface FakePrefix {
  id: string;
  zoneId: string;
  roleSlug: string;
  organizationId: string;
  base: string;
  tags?: string[];
}

interface FakeDeployment {
  privateIpAddressId: string | null;
  publicIpAddressId: string | null;
  endDate: Date | null;
}

interface FakeInterface {
  id: string;
  deviceId: string;
  northSouth: boolean;
  deletedAt: Date | null;
}

interface WhereId {
  where: { id: string };
}

interface IpUpdateManyArgs {
  where: { id?: { in: string[]; not?: string }; interfaceId?: { in: string[] }; deletedAt?: null };
  data: { deletedAt: Date | null; natInsideId?: null };
}

export const ZONE_ID = 'zone-1';
export const DEVICE_ID = 'device-1';
export const DEFAULT_PREFIX_ID = 'prefix-default';
export const DEFAULT_PREFIX_ORG = 'org-supplier';
export const VPC_PREFIX_ID = 'prefix-vpc';
export const NAT_PREFIX_ID = 'prefix-nat';

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

export function createStatefulNetrisDb() {
  const prefixes: FakePrefix[] = [
    {
      id: DEFAULT_PREFIX_ID,
      zoneId: ZONE_ID,
      roleSlug: 'primary',
      organizationId: DEFAULT_PREFIX_ORG,
      base: '10.5.0',
      tags: ['default-host-primary', 'north-south'],
    },
    { id: VPC_PREFIX_ID, zoneId: ZONE_ID, roleSlug: 'vpc-subnet', organizationId: 'org-customer', base: '172.16.0' },
    { id: NAT_PREFIX_ID, zoneId: ZONE_ID, roleSlug: 'nat', organizationId: 'org-supplier', base: '203.0.113' },
  ];
  const interfaces: FakeInterface[] = [
    { id: 'iface-ns-1', deviceId: DEVICE_ID, northSouth: true, deletedAt: null },
    { id: 'iface-ns-2', deviceId: DEVICE_ID, northSouth: true, deletedAt: null },
    { id: 'iface-inband', deviceId: DEVICE_ID, northSouth: false, deletedAt: null },
  ];
  const globalTags = new Set(['north-south', 'default-host-primary']);
  const ips = new Map<string, FakeIp>();
  const deployments = new Map<string, FakeDeployment>();
  const checkpoints = new Map<string, { steps: string[]; status: string }>();
  const deploymentNetris = new Map<string, number | null>();
  const clusterDeployments: Array<{ clusterId: string; deploymentId: string }> = [];
  const checkpointWrites: Array<{ deploymentId: string; step: string }> = [];
  let ipSeq = 0;

  function addIp(ip: Omit<FakeIp, 'deletedAt' | 'natInsideId'> & Partial<Pick<FakeIp, 'natInsideId'>>): FakeIp {
    const row: FakeIp = { natInsideId: null, deletedAt: null, ...ip };
    ips.set(row.id, row);
    return row;
  }

  function allocate(params: AllocateIpParams) {
    const prefix = prefixes.find((p) => p.id === params.prefixId);
    if (!prefix) throw new Error(`Prefix ${params.prefixId} not found`);
    const inUse = new Set([...ips.values()].filter((ip) => ip.deletedAt === null).map((ip) => ip.address.split('/')[0]));
    let host = 1;
    while (inUse.has(`${prefix.base}.${host}`)) host += 1;
    ipSeq += 1;
    const row = addIp({
      id: `ip-alloc-${ipSeq}`,
      address: `${prefix.base}.${host}/24`,
      prefixId: prefix.id,
      organizationId: params.organizationId,
      interfaceId: params.interfaceId ?? null,
      natInsideId: params.natInsideId ?? null,
    });
    return { id: row.id, address: row.address, vrfId: null };
  }

  function nsInterfaceIds(): string[] {
    return interfaces.filter((i) => i.northSouth && i.deletedAt === null).map((i) => i.id);
  }

  function activeIpsOn(interfaceIds: string[]): FakeIp[] {
    return [...ips.values()].filter(
      (ip) => ip.deletedAt === null && ip.interfaceId !== null && interfaceIds.includes(ip.interfaceId),
    );
  }

  async function executeRaw(sql: string, ...args: unknown[]): Promise<number> {
    const deploymentId = String(args[0]);
    if (sql.includes('INSERT INTO plugin_netris.netris_checkpoint')) {
      if (!checkpoints.has(deploymentId)) checkpoints.set(deploymentId, { steps: [], status: 'in_progress' });
      return 1;
    }
    if (sql.includes('array_append(completed_steps')) {
      const step = String(args[1]);
      checkpoints.get(deploymentId)?.steps.push(step);
      checkpointWrites.push({ deploymentId, step });
      return 1;
    }
    if (sql.includes("status = 'completed'")) {
      const checkpoint = checkpoints.get(deploymentId);
      if (checkpoint) checkpoint.status = 'completed';
      return 1;
    }
    if (sql.includes('INSERT INTO plugin_netris.deployment_netris')) {
      deploymentNetris.set(deploymentId, typeof args[1] === 'number' ? args[1] : null);
      return 1;
    }
    if (sql.includes('UPDATE plugin_netris.deployment_netris')) {
      deploymentNetris.set(deploymentId, typeof args[1] === 'number' ? args[1] : null);
      return 1;
    }
    if (sql.includes('DELETE FROM plugin_netris.deployment_netris')) {
      deploymentNetris.delete(deploymentId);
      return 1;
    }
    throw new Error(`Unhandled executeRaw: ${sql}`);
  }

  async function queryRaw(sql: string, ...args: unknown[]): Promise<unknown[]> {
    if (sql.includes('completed_steps AS "completedSteps"')) {
      const checkpoint = checkpoints.get(String(args[0]));
      return checkpoint ? [{ completedSteps: [...checkpoint.steps] }] : [];
    }
    if (sql.includes('netris_nat_rule_id AS "netrisNatRuleId"')) {
      const deploymentId = String(args[0]);
      return deploymentNetris.has(deploymentId)
        ? [{ netrisNatRuleId: deploymentNetris.get(deploymentId) ?? null }]
        : [];
    }
    if (sql.includes('count(*)::int AS "count"')) {
      const interfaceIds = stringArray(args[0]);
      const prefixId = String(args[1]);
      return [{ count: activeIpsOn(interfaceIds).filter((ip) => ip.prefixId === prefixId).length }];
    }
    if (sql.includes('AS "reassigned"')) {
      const interfaceIds = stringArray(args[0]);
      const deploymentId = String(args[1]);
      const nsIpIds = new Set(activeIpsOn(interfaceIds).map((ip) => ip.id));
      const reassigned = [...deployments.entries()].some(
        ([id, d]) =>
          id !== deploymentId &&
          d.endDate === null &&
          d.privateIpAddressId !== null &&
          nsIpIds.has(d.privateIpAddressId),
      );
      return [{ reassigned }];
    }
    throw new Error(`Unhandled queryRaw: ${sql}`);
  }

  const db = {
    $executeRawUnsafe: vi.fn(executeRaw),
    $queryRawUnsafe: vi.fn(queryRaw),
    $transaction: vi.fn(async <T>(callback: (tx: typeof db) => Promise<T>): Promise<T> => callback(db)),
    deployment: {
      findUnique: vi.fn(async ({ where }: WhereId) => {
        const deployment = deployments.get(where.id);
        return deployment
          ? { privateIpAddressId: deployment.privateIpAddressId, publicIpAddressId: deployment.publicIpAddressId }
          : null;
      }),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { privateIpAddressId: string | null; publicIpAddressId: string | null };
        }) => {
          const deployment = deployments.get(where.id);
          if (!deployment) throw new Error(`Deployment ${where.id} not found`);
          deployment.privateIpAddressId = data.privateIpAddressId;
          deployment.publicIpAddressId = data.publicIpAddressId;
          return deployment;
        },
      ),
    },
    ipAddress: {
      findUnique: vi.fn(async ({ where }: WhereId) => {
        const ip = ips.get(where.id);
        return ip ? { id: ip.id, address: ip.address, deletedAt: ip.deletedAt } : null;
      }),
      findMany: vi.fn(
        async ({
          where,
        }: {
          where: { id?: { in?: string[]; not?: string }; interfaceId?: { in: string[] }; deletedAt?: null };
        }) => {
          let matched = activeIpsOn(where.interfaceId?.in ?? nsInterfaceIds());
          if (where.id?.in) matched = matched.filter((ip) => where.id!.in!.includes(ip.id));
          if (where.id?.not) matched = matched.filter((ip) => ip.id !== where.id!.not);
          return matched;
        },
      ),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: { deletedAt: Date; natInsideId: null } }) => {
          const ip = ips.get(where.id);
          if (!ip) throw new Error(`IpAddress ${where.id} not found`);
          ip.deletedAt = data.deletedAt;
          ip.natInsideId = data.natInsideId;
          return ip;
        },
      ),
      updateMany: vi.fn(async ({ where, data }: IpUpdateManyArgs) => {
        let matched = [...ips.values()].filter((ip) => ip.deletedAt === null);
        if (where.interfaceId?.in) matched = matched.filter((ip) => ip.interfaceId !== null && where.interfaceId!.in.includes(ip.interfaceId!));
        if (where.id?.in) matched = matched.filter((ip) => where.id!.in!.includes(ip.id));
        if (where.id?.not) matched = matched.filter((ip) => ip.id !== where.id!.not);
        for (const ip of matched) {
          ip.deletedAt = data.deletedAt;
          if (data.natInsideId !== undefined) ip.natInsideId = data.natInsideId;
        }
        return { count: matched.length };
      }),
    },
    tag: {
      findFirst: vi.fn(async ({ where }: { where: { slug: string; organizationId: null } }) =>
        globalTags.has(where.slug) ? { id: `tag-${where.slug}` } : null,
      ),
    },
    tagAssignment: {
      findMany: vi.fn(
        async ({ where }: { where: { tagId: string; objectType: string; objectId?: { in: string[] } } }) => {
          if (where.objectType === 'PREFIX') {
            return prefixes
              .filter((p) => (p.tags ?? []).some((slug) => `tag-${slug}` === where.tagId))
              .map((p) => ({ objectId: p.id }));
          }
          return interfaces
            .filter((i) => i.northSouth && i.deletedAt === null && (!where.objectId || where.objectId.in.includes(i.id)))
            .map((i) => ({ objectId: i.id }));
        },
      ),
    },
    interface: {
      findFirst: vi.fn(async ({ where }: { where: { deviceId: string; id: { in: string[] } } }) => {
        const iface = interfaces.find(
          (i) => i.deviceId === where.deviceId && where.id.in.includes(i.id) && i.deletedAt === null,
        );
        return iface ? { id: iface.id, name: iface.id } : null;
      }),
      findMany: vi.fn(async ({ where }: { where: { deviceId: string } }) =>
        interfaces.filter((i) => i.deviceId === where.deviceId && i.deletedAt === null).map((i) => ({ id: i.id })),
      ),
    },
    prefix: {
      findFirst: vi.fn(async ({ where }: { where: { zoneId: string; deletedAt: null; id: { in: string[] } } }) => {
        const prefix = prefixes.find((p) => p.zoneId === where.zoneId && where.id.in.includes(p.id));
        return prefix ? { id: prefix.id, organizationId: prefix.organizationId } : null;
      }),
      findMany: vi.fn(async ({ where }: { where: { zoneId: string; prefixRole: { slug: string } } }) =>
        prefixes
          .filter((p) => p.zoneId === where.zoneId && p.roleSlug === where.prefixRole.slug)
          .sort((a, b) => (a.id < b.id ? -1 : 1))
          .map((p) => ({ id: p.id })),
      ),
    },
    cluster: {
      findFirst: vi.fn(async () => ({ id: 'cluster-1' })),
      create: vi.fn(),
    },
    clusterDeployment: {
      findFirst: vi.fn(async ({ where }: { where: { deploymentId: string } }) => {
        const membership = clusterDeployments.find((m) => m.deploymentId === where.deploymentId);
        return membership ? { clusterId: membership.clusterId, cluster: { zoneId: ZONE_ID } } : null;
      }),
      upsert: vi.fn(async ({ create }: { create: { clusterId: string; deploymentId: string } }) => {
        clusterDeployments.push(create);
        return create;
      }),
      deleteMany: vi.fn(async ({ where }: { where: { deploymentId: string } }) => {
        const before = clusterDeployments.length;
        for (let i = clusterDeployments.length - 1; i >= 0; i -= 1) {
          if (clusterDeployments[i]?.deploymentId === where.deploymentId) clusterDeployments.splice(i, 1);
        }
        return { count: before - clusterDeployments.length };
      }),
    },
    device: {
      findUnique: vi.fn(async () => ({ zoneId: ZONE_ID })),
    },
    zone: {
      findUnique: vi.fn(async () => ({ eastWestNetworkType: 'ETHERNET', infinibandPartitionManager: null })),
    },
  };

  return {
    db,
    ips,
    prefixes,
    globalTags,
    interfaces,
    deployments,
    checkpoints,
    checkpointWrites,
    allocate,
    addIp,
    addDeployment(id: string, deployment: Partial<FakeDeployment> = {}) {
      deployments.set(id, { privateIpAddressId: null, publicIpAddressId: null, endDate: null, ...deployment });
    },
    activeNsIps: () => activeIpsOn(nsInterfaceIds()),
    activeNsPlaceholders: () => activeIpsOn(nsInterfaceIds()).filter((ip) => ip.prefixId === DEFAULT_PREFIX_ID),
  };
}

export type StatefulNetrisDb = ReturnType<typeof createStatefulNetrisDb>;

export function stubNetrisSide(service: unknown) {
  if (typeof service !== 'object' || service === null) throw new Error('service must be an object');
  const stubs = {
    resolveNetrisServerId: vi.fn().mockResolvedValue(42),
    createDnatRule: vi.fn().mockResolvedValue(1234),
    assignDeviceToVnet: vi.fn().mockResolvedValue(undefined),
    resetDeviceVnet: vi.fn().mockResolvedValue(undefined),
    assignServerToNetrisCluster: vi.fn().mockResolvedValue(undefined),
    removeServerFromNetrisCluster: vi.fn().mockResolvedValue(undefined),
  };
  for (const [name, stub] of Object.entries(stubs)) Reflect.set(service, name, stub);
  return stubs;
}

export const VPC_ROW = {
  clusterId: 'cluster-1',
  netrisVnetId: 99,
  netrisTenantId: 1,
  netrisVpcId: 2,
  subnetPrefixId: VPC_PREFIX_ID,
};
