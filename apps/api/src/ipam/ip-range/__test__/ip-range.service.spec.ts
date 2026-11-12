import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@repo/database';
import { TagAssignmentRepository } from '@repo/tags';
import { DhcpConfigPublisherService } from 'src/brokkr-bridge/dhcp/dhcp-config-publisher.service';
import { DesignationOperatorPolicy } from 'src/common/authz/operator-policy';
import { ContextService } from 'src/common/context/context.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_ID, TestContextService } from '../../__test__/test-context-service';
import { IpRangeRepository } from '../ip-range.repository';
import { IpRangeService } from '../ip-range.service';

const prefixRow = {
  id: 'prefix-1',
  prefix: '10.0.0.0/24',
  status: 'ACTIVE',
  role: null,
  zoneId: null,
  organizationId: ORG_ID,
  vrfId: null,
  parentId: null,
  vlanId: null,
  gatewayIpId: null,
  vrrpVipId: null,
  prefixRoleId: null,
  enableVlanTag: false,
  bondParameters: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
};

const rangeRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'range-1',
  start: '10.0.0.10',
  end: '10.0.0.20',
  status: 'ACTIVE',
  purpose: null,
  organizationId: ORG_ID,
  prefixId: 'prefix-1',
  vrfId: null,
  zoneId: null,
  roleId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
  ...overrides,
});

const serializationError = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('conflict', { code, clientVersion: 'test', meta });

const isOverlapQuery = (sql: string) => /FROM "IpRange" r\s+WHERE \?\s+LIMIT 1/.test(sql);

const sqlOf = (strings: TemplateStringsArray) => strings.join('?');

describe('IpRangeService serialization', () => {
  let overlapRows: unknown[];
  let existingRange: ReturnType<typeof rangeRow>;
  const txQueryRaw = vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = sqlOf(strings);
    if (sql.includes('FROM "Prefix"')) return Promise.resolve([prefixRow]);
    if (sql.includes('AS normalized')) return Promise.resolve([{ normalized: String(values[0]) }]);
    if (sql.includes('"sameVersion"')) return Promise.resolve([{ sameVersion: true }]);
    if (sql.includes('AS valid')) return Promise.resolve([{ valid: true }]);
    if (sql.includes('"startContained"')) return Promise.resolve([{ startContained: true, endContained: true }]);
    if (sql.includes('FROM "IpRange" r') && sql.includes('WHERE r.id =')) return Promise.resolve([existingRange]);
    if (sql.includes('WHERE r.id =') && sql.includes('LIMIT 1')) {
      return Promise.resolve([
        { ...rangeRow(), prefix: '10.0.0.0/24', vrfName: null, zoneName: null, roleName: null, usedCount: 0 },
      ]);
    }
    if (isOverlapQuery(sql)) return Promise.resolve(overlapRows);
    if (sql.includes('INSERT INTO "IpRange"')) return Promise.resolve([rangeRow()]);
    if (sql.includes('UPDATE "IpRange"')) return Promise.resolve([rangeRow({ end: '10.0.0.25' })]);
    return Promise.reject(new Error(`Unexpected query: ${sql}`));
  });
  const tx = { $queryRaw: txQueryRaw, $executeRaw: vi.fn(), changelog: { create: vi.fn().mockResolvedValue({}) } };
  const outerQueryRaw = vi.fn().mockResolvedValue([]);
  const transaction = vi.fn((work: (client: typeof tx) => Promise<unknown>) => work(tx));
  const republishPrefixes = vi.fn();
  const emitted = (fragment: string) => txQueryRaw.mock.calls.some(([strings]) => sqlOf(strings).includes(fragment));
  let service: IpRangeService;

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    overlapRows = [];
    existingRange = rangeRow();
    transaction.mockImplementation((work: (client: typeof tx) => Promise<unknown>) => work(tx));

    const moduleRef = await Test.createTestingModule({
      providers: [
        IpRangeService,
        IpRangeRepository,
        { provide: DhcpConfigPublisherService, useValue: { republishPrefixes } },
        { provide: TagAssignmentRepository, useValue: { tagsByObject: vi.fn().mockResolvedValue(new Map()) } },
        {
          provide: PrismaClient,
          useValue: {
            $queryRaw: outerQueryRaw,
            $transaction: transaction,
            changelog: { create: vi.fn() },
          },
        },
        { provide: ContextService, useValue: new TestContextService(new DesignationOperatorPolicy()) },
      ],
    }).compile();

    service = moduleRef.get(IpRangeService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const createInput = { prefixId: 'prefix-1', start: '10.0.0.10', end: '10.0.0.20' };

  it('runs the placement check and insert inside a serializable transaction', async () => {
    const created = await service.createIpRange(createInput);

    expect(created.id).toBe('range-1');
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
    expect(emitted('INSERT INTO "IpRange"')).toBe(true);
    expect(outerQueryRaw).not.toHaveBeenCalled();
    expect(tx.changelog.create).toHaveBeenCalled();
  });

  it('rejects an overlapping create inside the transaction without inserting', async () => {
    overlapRows = [{ id: 'other', start: '10.0.0.15', end: '10.0.0.30' }];

    await expect(service.createIpRange(createInput)).rejects.toBeInstanceOf(ConflictException);
    expect(emitted('INSERT INTO "IpRange"')).toBe(false);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('maps an exhausted serialization failure (P2034) to a 409', async () => {
    transaction.mockRejectedValue(serializationError('P2034'));

    await expect(service.createIpRange(createInput)).rejects.toBeInstanceOf(ConflictException);
    expect(transaction).toHaveBeenCalledTimes(5);
    expect(republishPrefixes).not.toHaveBeenCalled();
  });

  it('maps a raw-query serialization failure (P2010 / 40001) to a 409', async () => {
    transaction.mockRejectedValue(serializationError('P2010', { code: '40001' }));

    await expect(service.createIpRange(createInput)).rejects.toBeInstanceOf(ConflictException);
    expect(transaction).toHaveBeenCalledTimes(5);
  });

  it('maps a pg driver adapter serialization failure (P2010 / 40001) to a 409', async () => {
    transaction.mockRejectedValue(
      serializationError('P2010', {
        driverAdapterError: { name: 'DriverAdapterError', cause: { originalCode: '40001' } },
      }),
    );

    await expect(service.createIpRange(createInput)).rejects.toBeInstanceOf(ConflictException);
    expect(transaction).toHaveBeenCalledTimes(5);
  });

  it('retries a transient serialization failure and then succeeds', async () => {
    transaction.mockRejectedValueOnce(serializationError('P2034'));

    const created = await service.createIpRange(createInput);

    expect(created.id).toBe('range-1');
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(republishPrefixes).toHaveBeenCalledWith(['prefix-1']);
  });

  it('does not retry or map a connection-pool timeout (P2024)', async () => {
    const poolTimeout = serializationError('P2024');
    transaction.mockRejectedValue(poolTimeout);

    await expect(service.createIpRange(createInput)).rejects.toBe(poolTimeout);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('re-reads the existing range inside the transaction on a bounds-moving update', async () => {
    existingRange = rangeRow({ start: '10.0.0.12' });

    await service.updateIpRange('range-1', { end: '10.0.0.25' });

    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
    expect(outerQueryRaw).not.toHaveBeenCalled();
    const boundsCheck = txQueryRaw.mock.calls.find(([strings]) => sqlOf(strings).includes('AS valid'));
    expect(boundsCheck?.slice(1, 3)).toEqual(['10.0.0.12', '10.0.0.25']);
  });

  it('rejects an overlapping update inside the transaction without writing', async () => {
    overlapRows = [{ id: 'other', start: '10.0.0.22', end: '10.0.0.30' }];

    await expect(service.updateIpRange('range-1', { end: '10.0.0.25' })).rejects.toBeInstanceOf(ConflictException);
    expect(emitted('UPDATE "IpRange"')).toBe(false);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(republishPrefixes).not.toHaveBeenCalled();
  });

  it('excludes the range being updated from its own overlap check', async () => {
    await service.updateIpRange('range-1', { end: '10.0.0.25' });

    const overlapCall = txQueryRaw.mock.calls.find(([strings]) => isOverlapQuery(sqlOf(strings)));
    const clauses = overlapCall?.[1];
    expect(clauses).toBeInstanceOf(Prisma.Sql);
    if (!(clauses instanceof Prisma.Sql)) return;
    expect(clauses.sql).toContain('r.id <>');
    expect(clauses.values.at(-1)).toBe('range-1');
  });

  it('does not exclude any range from the overlap check on create', async () => {
    await service.createIpRange(createInput);

    const overlapCall = txQueryRaw.mock.calls.find(([strings]) => isOverlapQuery(sqlOf(strings)));
    const clauses = overlapCall?.[1];
    expect(clauses).toBeInstanceOf(Prisma.Sql);
    if (!(clauses instanceof Prisma.Sql)) return;
    expect(clauses.sql).not.toContain('r.id <>');
  });

  it('maps a serialization failure on a bounds-moving update to a 409', async () => {
    transaction.mockRejectedValue(serializationError('P2034'));

    await expect(service.updateIpRange('range-1', { end: '10.0.0.25' })).rejects.toBeInstanceOf(ConflictException);
  });
});

const TAG = { id: 'tag-1', name: 'pool', slug: 'pool', color: null };

function build() {
  const repository = {
    listIpRanges: vi.fn().mockResolvedValue({
      data: [{ id: 'range-1' }, { id: 'range-2' }],
      meta: { page: 1, pageSize: 50, totalItems: 2, totalPages: 1 },
    }),
    findById: vi.fn().mockResolvedValue({ id: 'range-1' }),
  };
  const tagAssignments = { tagsByObject: vi.fn().mockResolvedValue(new Map([['range-1', [TAG]]])) };
  const service = new IpRangeService(
    repository as unknown as IpRangeRepository,
    { requirePermission: vi.fn() } as unknown as ContextService,
    {} as DhcpConfigPublisherService,
    tagAssignments as unknown as TagAssignmentRepository,
  );
  return { service, tagAssignments };
}

describe('IpRangeService', () => {
  it('attaches each range its tags in one lookup for the page', async () => {
    const { service, tagAssignments } = build();

    const page = await service.listIpRanges({ page: 1 });

    expect(tagAssignments.tagsByObject).toHaveBeenCalledWith('IP_RANGE', ['range-1', 'range-2']);
    expect(page.data).toEqual([
      { id: 'range-1', tags: [TAG] },
      { id: 'range-2', tags: [] },
    ]);
  });

  it('attaches tags to a single read', async () => {
    const { service } = build();

    await expect(service.findById('range-1')).resolves.toEqual({ id: 'range-1', tags: [TAG] });
  });
});
