import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { JobType, LifecycleJobPhase, Prisma, RequestSource } from '@repo/database';
import { LifecycleJobRecord } from '@repo/lifecycle';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CommissioningDiagnosticsService,
  OperatorCommissioningDiagnosticsService,
} from '../commissioning-diagnostics.service';
import { DiscoveryPendingReader } from '../discovery-pending.reader';

const ZONE_ID = '550e8400-e29b-41d4-a716-446655440000';
const OTHER_ZONE = '660e8400-e29b-41d4-a716-446655440000';
const ORG_ID = 'org-1';
const PREFIX_ID = '33333333-3333-3333-3333-333333333333';
const JOB_ID = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';
const MAC = '3c:ec:ef:1a:2b:3c';
const BMC_IP = '10.0.0.10';
const NOW = '2026-09-16T12:00:00.000Z';

type Reply = [Error | null, unknown];

const READY_ROW = {
  id: PREFIX_ID,
  cidr: '10.0.1.0/24',
  role: 'PRIMARY',
  dhcpMode: 'AUTHORITATIVE',
  dhcpLeaseTtlSeconds: null,
  ipxeBuildTarget: 'IPXE',
  dhcpOptions: [],
  dhcpProxyAllowedMacs: [],
  dhcpProxyPeerAuthoritative: false,
  dhcpRelayAgentIp: null,
};

const standby = (answering: boolean) =>
  JSON.stringify({ is_leader: answering, hydrated: true, answering, pxe_port_bound: true });

function enrichmentJob(zoneId = ZONE_ID): LifecycleJobRecord {
  return LifecycleJobRecord.build({
    id: JOB_ID,
    jobType: JobType.Enrichment,
    phase: LifecycleJobPhase.DISPATCHED,
    deviceId: null,
    deploymentId: null,
    organizationId: null,
    performedBy: null,
    source: RequestSource.SYSTEM,
    payload: { source: 'manual', zoneId },
  });
}

function setup(opts: {
  presence?: Record<string, Record<string, string>> | Error;
  prefixRows?: Array<Record<string, unknown>>;
  gatewayRows?: Array<{ address: string; routingPriority: number | null }>;
  pending?: Array<Record<string, string>>;
  markerExecs?: Reply[][];
  zone?: { id: string; organizationId: string } | null;
  requirePermission?: () => void;
  operator?: boolean;
}) {
  const presence = opts.presence ?? {};
  const pendingKeys = (opts.pending ?? []).map((_, i) => `${ZONE_ID}:discovery:pending:mac-${i}`);
  const markerExecs = [...(opts.markerExecs ?? [])];
  const markerKeys: string[] = [];
  const pipelines: Array<'pending' | 'marker'> = [];
  const redis = {
    scan: vi.fn(async (_cursor: string, _m: string, pattern: string) => {
      if (pattern.includes(':bridge:instance:')) {
        if (presence instanceof Error) throw presence;
        return ['0', Object.keys(presence)] as [string, string[]];
      }
      return ['0', pendingKeys] as [string, string[]];
    }),
    hgetall: vi.fn(async (key: string) => (presence instanceof Error ? {} : (presence[key] ?? {}))),
    pipeline: vi.fn(() => {
      const chain = {
        kind: 'marker' as 'pending' | 'marker',
        hgetall: (key: string) => {
          if (key.includes(':discovery:pending:')) chain.kind = 'pending';
          markerKeys.push(key);
          return chain;
        },
        get: (key: string) => {
          markerKeys.push(key);
          return chain;
        },
        exists: (key: string) => {
          markerKeys.push(key);
          return chain;
        },
        exec: async () => {
          pipelines.push(chain.kind);
          if (chain.kind === 'pending') return (opts.pending ?? []).map((record): Reply => [null, record]);
          return markerExecs.shift() ?? [];
        },
      };
      return chain;
    }),
    xrange: vi.fn(async () => [] as Array<[string, string[]]>),
  };
  const prisma = {
    zone: {
      findUnique: vi.fn(async () =>
        opts.zone === undefined
          ? { id: ZONE_ID, organizationId: ORG_ID, deletedAt: null }
          : opts.zone
            ? { ...opts.zone, deletedAt: null }
            : null,
      ),
    },
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = Prisma.sql(strings, ...values).sql;
      if (sql.includes('FROM "Gateway" g')) return opts.gatewayRows ?? [];
      if (sql.includes('FROM "Prefix" p')) return opts.prefixRows ?? [];
      return [];
    }),
  };
  const contextService = {
    organizationId: ORG_ID,
    requirePermission: vi.fn(opts.requirePermission ?? (() => undefined)),
    buildAuditPayload: vi.fn(() => ({ triggeredBy: 'user-1' })),
  };
  const jobEvents = { read: vi.fn(async () => ({ data: [], meta: { truncated: false, cap: 500 } })) };
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const pendingReader = new DiscoveryPendingReader(redis as never, logger);
  const Service = opts.operator ? OperatorCommissioningDiagnosticsService : CommissioningDiagnosticsService;
  const service = new Service(
    redis as never,
    prisma as never,
    contextService as never,
    pendingReader,
    jobEvents as never,
    logger as never,
  );
  return { service, redis, prisma, contextService, jobEvents, logger, markerKeys, pipelines };
}

beforeEach(() => vi.useFakeTimers({ now: new Date(NOW) }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('CommissioningDiagnosticsService.getPreflight', () => {
  it('composes zone-controller health, prefix findings and the gateway check into one zone verdict', async () => {
    const { service, prisma } = setup({
      presence: {
        [`${ZONE_ID}:bridge:instance:zctrl-a`]: {
          instance_id: 'zctrl-a',
          registered_at: String(Date.now() / 1000),
          is_leader: 'True',
          dhcp_standby_health: standby(true),
        },
      },
      prefixRows: [READY_ROW],
      gatewayRows: [{ address: '10.0.1.1', routingPriority: null }],
    });
    const out = await service.getPreflight(ZONE_ID);
    expect(out).toMatchObject({
      zoneId: ZONE_ID,
      ready: true,
      zoneServesDhcp: true,
      findings: [],
      evaluated: { bridgeHealth: true, gateway: true, checkedAt: NOW },
    });
    expect(out.bridges).toEqual([
      {
        instanceId: 'zctrl-a',
        online: true,
        isLeader: true,
        dhcp: { isLeader: true, hydrated: true, answering: true, pxePortBound: true },
      },
    ]);
    expect(out.prefixes).toEqual([
      {
        prefixId: PREFIX_ID,
        cidr: '10.0.1.0/24',
        role: 'PRIMARY',
        dhcpMode: 'AUTHORITATIVE',
        gatewayAddress: '10.0.1.1',
      },
    ]);
    const sqls = prisma.$queryRaw.mock.calls.map((call) => Prisma.sql(call[0], ...call.slice(1)).sql);
    expect(sqls.every((sql) => sql.includes('AND p."organizationId" = ?'))).toBe(true);
  });

  it('raises PXE-117 for a gateway-less PRIMARY prefix and reports health unknown without the standby field', async () => {
    const { service } = setup({
      presence: {
        [`${ZONE_ID}:bridge:instance:zctrl-a`]: { instance_id: 'zctrl-a', registered_at: String(Date.now() / 1000) },
      },
      prefixRows: [{ ...READY_ROW, dhcpMode: null }],
      gatewayRows: [],
    });
    const out = await service.getPreflight(ZONE_ID);
    expect(out.findings.map((f) => [f.code, f.source, f.prefixId])).toEqual([
      ['PXE-102', 'hub-prefix', PREFIX_ID],
      ['PXE-107', 'bridge-health', null],
      ['PXE-117', 'hub-prefix', PREFIX_ID],
    ]);
    expect(out.ready).toBe(false);
    expect(out.zoneServesDhcp).toBeNull();
  });

  it('raises PXE-117 when the gateway read finds no live address, even on a prefix the zone serves DHCP on', async () => {
    const { service } = setup({
      presence: {
        [`${ZONE_ID}:bridge:instance:zctrl-a`]: {
          instance_id: 'zctrl-a',
          registered_at: String(Date.now() / 1000),
          is_leader: 'True',
          dhcp_standby_health: standby(true),
        },
      },
      prefixRows: [READY_ROW],
      gatewayRows: [],
    });
    const out = await service.getPreflight(ZONE_ID);
    expect(out.findings.map((f) => [f.code, f.source, f.prefixId])).toEqual([['PXE-117', 'hub-prefix', PREFIX_ID]]);
    expect(out.findings[0]?.message).toBe(
      'Prefix 10.0.1.0/24 has no live gateway; every commissioned device on it will fall back to DHCP',
    );
    expect(out.zoneServesDhcp).toBe(true);
    expect(out.ready).toBe(false);
    expect(out.prefixes[0]?.gatewayAddress).toBeNull();
  });

  it('reports the zone-controller health as not evaluated when redis cannot be read', async () => {
    const { service, logger } = setup({
      presence: new Error('ECONNREFUSED'),
      prefixRows: [READY_ROW],
      gatewayRows: [{ address: '10.0.1.1', routingPriority: null }],
    });
    const out = await service.getPreflight(ZONE_ID);
    expect(out.evaluated.bridgeHealth).toBe(false);
    expect(out.ready).toBe(false);
    expect(out.findings.map((f) => f.code)).toEqual(['PXE-107']);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('ECONNREFUSED'));
  });

  it('gates on the commissioning role and the zone ownership before reading anything', async () => {
    const forbidden = setup({
      requirePermission: () => {
        throw new ForbiddenException();
      },
    });
    await expect(forbidden.service.getPreflight(ZONE_ID)).rejects.toBeInstanceOf(ForbiddenException);
    expect(forbidden.redis.scan).not.toHaveBeenCalled();

    const foreign = setup({ zone: { id: ZONE_ID, organizationId: 'org-2' } });
    await expect(foreign.service.getPreflight(ZONE_ID)).rejects.toBeInstanceOf(NotFoundException);
    expect(foreign.redis.scan).not.toHaveBeenCalled();
  });
});

describe('OperatorCommissioningDiagnosticsService zone scope', () => {
  const OTHER_ORG = 'org-2';

  it('reads a zone the caller org does not own, as the zone org, without the tenant permission', async () => {
    const operator = setup({ operator: true, zone: { id: ZONE_ID, organizationId: OTHER_ORG } });
    await expect(operator.service.getPreflight(ZONE_ID)).resolves.toMatchObject({ zoneId: ZONE_ID });
    expect(operator.contextService.requirePermission).not.toHaveBeenCalled();
    const queriedOrgs = operator.prisma.$queryRaw.mock.calls.flatMap(
      ([strings, ...values]) => Prisma.sql(strings, ...values).values,
    );
    expect(queriedOrgs).toContain(OTHER_ORG);
  });

  it('answers 404 for a missing zone', async () => {
    const operator = setup({ operator: true, zone: null });
    await expect(operator.service.getPreflight(ZONE_ID)).rejects.toBeInstanceOf(NotFoundException);
    expect(operator.redis.scan).not.toHaveBeenCalled();
  });
});

describe('CommissioningDiagnosticsService.getBootTrail', () => {
  it('leads with the MAC the pending record names, reads its markers and reports the handoff', async () => {
    const chain = JSON.stringify({
      atMs: 1789560139000,
      deviceId: JOB_ID,
      flavor: 'light',
      flavorReason: 'tag',
      kernelNetwork: 'dhcp-fallback',
      kernelIp: null,
      casperParams: 0,
      jobId: JOB_ID,
    });
    const { service, markerKeys } = setup({
      pending: [{ mac: MAC, ip: '10.0.1.5', ipmi_ip: BMC_IP }],
      markerExecs: [
        [
          [null, 0],
          [null, 1],
          [null, 0],
          [null, 0],
        ],
        [
          [null, {}],
          [null, chain],
          [null, 1],
          [null, null],
          [null, JSON.stringify({ atMs: 1789560141000, file: 'vmlinuz' })],
        ],
        [[null, null]],
      ],
    });
    const out = await service.getBootTrail(ZONE_ID, {
      macs: 'aa:bb:cc:dd:ee:ff',
      bmcIp: BMC_IP,
      expectedSince: '2026-09-16T11:00:00.000Z',
    });
    expect(out).toMatchObject({
      zoneId: ZONE_ID,
      bmcIp: BMC_IP,
      pxeMac: MAC,
      pxeMacSource: 'marker',
      candidateMacs: ['aa:bb:cc:dd:ee:ff'],
      bootExpected: { expected: true, since: '2026-09-16T11:00:00.000Z', reason: 'active-job' },
      evaluated: { bootTrail: true, gateway: false },
      readAt: NOW,
    });
    expect(out.trail).toMatchObject({
      chainReached: true,
      chainAtMs: 1789560139000,
      chainDeviceMismatch: false,
      handoff: { flavor: 'light', kernelNetwork: 'dhcp-fallback', imagesFetchedAt: 1789560141000, isoFetchedAt: null },
    });
    expect(markerKeys.filter((key) => key.includes(':discovery:iso:'))).toEqual([`${ZONE_ID}:discovery:iso:${JOB_ID}`]);
  });

  it('falls back to the query MACs in order when no pending record matches', async () => {
    const { service } = setup({
      markerExecs: [
        [
          [null, 0],
          [null, 0],
          [null, 0],
          [null, 0],
        ],
        [
          [null, {}],
          [null, null],
          [null, 0],
        ],
      ],
    });
    const out = await service.getBootTrail(ZONE_ID, { macs: `${MAC}, aa:bb:cc:dd:ee:ff` });
    expect(out).toMatchObject({
      pxeMac: MAC,
      pxeMacSource: 'name-order',
      candidateMacs: ['aa:bb:cc:dd:ee:ff'],
      bootExpected: { expected: false, since: null, reason: 'none' },
    });
    expect(out.trail.readError).toBeNull();
    expect(out.trail.chainReached).toBe(false);
  });

  it('reports an unreadable trail when neither the query nor the pending store names a MAC', async () => {
    const { service, redis } = setup({});
    const out = await service.getBootTrail(ZONE_ID, { bmcIp: BMC_IP });
    expect(out).toMatchObject({ pxeMac: null, pxeMacSource: null, candidateMacs: [] });
    expect(out.trail.readError).toBe('no candidate MAC');
    expect(out.evaluated).toEqual({ bootTrail: false, gateway: false });
    expect(redis.pipeline).toHaveBeenCalledTimes(0);
  });

  it('gates on the commissioning role and the zone before reading the pending store', async () => {
    const forbidden = setup({
      requirePermission: () => {
        throw new ForbiddenException();
      },
    });
    await expect(forbidden.service.getBootTrail(ZONE_ID, { macs: MAC })).rejects.toBeInstanceOf(ForbiddenException);
    expect(forbidden.redis.scan).not.toHaveBeenCalled();

    const missing = setup({ zone: null });
    await expect(missing.service.getBootTrail(ZONE_ID, { macs: MAC })).rejects.toBeInstanceOf(NotFoundException);
    expect(missing.redis.scan).not.toHaveBeenCalled();
    expect(missing.redis.pipeline).not.toHaveBeenCalled();
  });
});

describe('CommissioningDiagnosticsService attempts', () => {
  it('pages the zone enrichment jobs as job summaries', async () => {
    const row = enrichmentJob().data;
    const page = vi.spyOn(LifecycleJobRecord, 'findPageByTargetUnscoped').mockResolvedValue({
      data: [{ ...row, createdAt: new Date(NOW), updatedAt: new Date(NOW), linkedJobId: null }],
      meta: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
    } as never);
    const { service } = setup({});
    const out = await service.listAttempts(ZONE_ID, { page: 1 });
    expect(page).toHaveBeenCalledWith({ page: 1 }, { zoneId: ZONE_ID, jobType: JobType.Enrichment });
    expect(out.data).toEqual([
      expect.objectContaining({ id: JOB_ID, jobType: JobType.Enrichment, deviceId: null, completedAt: null }),
    ]);
    expect(out.meta.totalItems).toBe(1);
  });

  it('reads the events of a zone enrichment job through the events service and 404s a foreign job', async () => {
    const find = vi.spyOn(LifecycleJobRecord, 'findByIdUnscoped').mockResolvedValue(enrichmentJob());
    const { service, jobEvents } = setup({});
    await expect(service.listAttemptEvents(ZONE_ID, JOB_ID)).resolves.toEqual({
      data: [],
      meta: { truncated: false, cap: 500 },
    });
    expect(jobEvents.read).toHaveBeenCalledWith(JOB_ID);

    find.mockResolvedValue(enrichmentJob(OTHER_ZONE));
    await expect(service.listAttemptEvents(ZONE_ID, JOB_ID)).rejects.toBeInstanceOf(NotFoundException);
    expect(jobEvents.read).toHaveBeenCalledTimes(1);
  });

  it('reads the log stream under the zone for an enrichment job and 404s a foreign job', async () => {
    const find = vi.spyOn(LifecycleJobRecord, 'findByIdUnscoped').mockResolvedValue(enrichmentJob());
    const { service, redis, logger } = setup({});
    await expect(service.getAttemptLogs(ZONE_ID, JOB_ID, { limit: 100 })).resolves.toEqual({
      entries: [],
      nextCursor: null,
    });
    expect(redis.xrange).toHaveBeenCalledWith(`${ZONE_ID}:job:logs:${JOB_ID}`, '-', '+', 'COUNT', 100);
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining(`job=${JOB_ID} actor=user-1`));

    find.mockResolvedValue(null);
    await expect(service.getAttemptLogs(ZONE_ID, JOB_ID, { limit: 100 })).rejects.toBeInstanceOf(NotFoundException);
    expect(redis.xrange).toHaveBeenCalledTimes(1);
  });

  it('gates the attempt page on the commissioning role and the zone before paging the jobs', async () => {
    const page = vi.spyOn(LifecycleJobRecord, 'findPageByTargetUnscoped');
    const forbidden = setup({
      requirePermission: () => {
        throw new ForbiddenException();
      },
    });
    await expect(forbidden.service.listAttempts(ZONE_ID, { page: 1 })).rejects.toBeInstanceOf(ForbiddenException);

    const missing = setup({ zone: null });
    await expect(missing.service.listAttempts(ZONE_ID, { page: 1 })).rejects.toBeInstanceOf(NotFoundException);
    expect(page).not.toHaveBeenCalled();
  });

  it('gates the attempt events on the commissioning role before looking the job up', async () => {
    const find = vi.spyOn(LifecycleJobRecord, 'findByIdUnscoped').mockResolvedValue(enrichmentJob());
    const { service, jobEvents } = setup({
      requirePermission: () => {
        throw new ForbiddenException();
      },
    });
    await expect(service.listAttemptEvents(ZONE_ID, JOB_ID)).rejects.toBeInstanceOf(ForbiddenException);
    expect(find).not.toHaveBeenCalled();
    expect(jobEvents.read).not.toHaveBeenCalled();
  });

  it('gates the attempt logs on the commissioning role before looking the job up', async () => {
    const find = vi.spyOn(LifecycleJobRecord, 'findByIdUnscoped').mockResolvedValue(enrichmentJob());
    const { service, redis } = setup({
      requirePermission: () => {
        throw new ForbiddenException();
      },
    });
    await expect(service.getAttemptLogs(ZONE_ID, JOB_ID, { limit: 100 })).rejects.toBeInstanceOf(ForbiddenException);
    expect(find).not.toHaveBeenCalled();
    expect(redis.xrange).not.toHaveBeenCalled();
  });
});
