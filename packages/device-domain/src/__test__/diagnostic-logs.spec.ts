import { ActiveRecordRegistry } from '@repo/active-record';
import { Prisma } from '@repo/database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  countDevicesWithUnreviewedDiagnosticLogs,
  isDiagnosticLogsFilterValue,
  loadDeviceIdsByDiagnosticLogsState,
  loadDiagnosticLogStates,
} from '../diagnostic-logs';

describe('diagnostic logs', () => {
  const queries: Prisma.Sql[] = [];
  let reply: unknown[] = [];
  const queryRaw = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    queries.push(Prisma.sql(strings, ...values));
    return reply;
  });

  beforeEach(() => {
    queries.length = 0;
    reply = [];
    queryRaw.mockClear();
    ActiveRecordRegistry.configureForTest({ $queryRaw: queryRaw }, null);
  });

  afterEach(() => vi.clearAllMocks());

  const sql = (index = 0): string => queries[index]?.sql ?? '';
  const values = (index = 0): unknown[] => queries[index]?.values ?? [];

  it('counts only open fail/warn `brokkr-support` reports on the active deployment', async () => {
    await loadDiagnosticLogStates(['a'], 'sup-1');
    expect(sql()).toContain('dep."endDate" IS NULL');
    expect(sql()).toContain('dd."completedAt" IS NULL');
    expect(sql()).toContain(`dd."data"->>'source' = 'brokkr-support'`);
    expect(sql()).toContain(`dd."data"->>'verdict_level' IN ('fail', 'warn')`);
  });

  it('pins the per-row state to the caller organisation so other tenants never leak in', async () => {
    await loadDiagnosticLogStates(['a'], 'sup-1');
    expect(sql()).toContain('d."supplierId" =');
    expect(values()).toContain('sup-1');
  });

  it('reports the worst open verdict per device and whether support has viewed all of them', async () => {
    reply = [
      { deviceId: 'a', hasFail: true, reviewed: false },
      { deviceId: 'b', hasFail: false, reviewed: true },
    ];
    expect(Object.fromEntries(await loadDiagnosticLogStates(['a', 'b', 'c'], null))).toEqual({
      a: { level: 'fail', reviewed: false },
      b: { level: 'warn', reviewed: true },
    });
  });

  it('skips the state query for an empty page', async () => {
    expect((await loadDiagnosticLogStates([], 'sup-1')).size).toBe(0);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('applies the same report scope to the row state and the filter so badge and filter never disagree', async () => {
    await loadDiagnosticLogStates(['a'], 'sup-1');
    await loadDeviceIdsByDiagnosticLogsState(['Reviewed'], 'sup-1');
    const scope = `dd."data"->>'verdict_level' IN ('fail', 'warn')`;
    expect(sql(0)).toContain(scope);
    expect(sql(1)).toContain(scope);
    expect(sql(1)).toContain('dep."endDate" IS NULL');
  });

  it('pins the filter to the supplier for the main app and passes the requested review states', async () => {
    await loadDeviceIdsByDiagnosticLogsState(['Reviewed'], 'sup-1');
    expect(values()).toContain('sup-1');
    expect(values()).toEqual(expect.arrayContaining([false, true]));
    expect(sql()).toContain('bool_and(dd."completedAt" IS NOT NULL OR dd."acknowledgedAt" IS NOT NULL)');
  });

  it('leaves the supplier unpinned only when admin explicitly passes null', async () => {
    await loadDeviceIdsByDiagnosticLogsState(['Unreviewed'], null);
    expect(values()).toContain(null);
  });

  it('can find servers whose logs support already completed, so closed cases stay discoverable', async () => {
    await loadDeviceIdsByDiagnosticLogsState(['Completed'], null);
    expect(sql()).toContain('bool_or(dd."completedAt" IS NOT NULL)');
    expect(sql().split('GROUP BY')[0]).not.toContain('dd."completedAt" IS NULL');
  });

  it('skips the filter query when no states were requested', async () => {
    expect(await loadDeviceIdsByDiagnosticLogsState([], null)).toEqual([]);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('counts unreviewed servers in the database instead of loading every id', async () => {
    reply = [{ count: 2n }];
    expect(await countDevicesWithUnreviewedDiagnosticLogs(null)).toBe(2);
    expect(sql()).toContain('COUNT(*)');
  });

  it('accepts only the published filter values', () => {
    expect(isDiagnosticLogsFilterValue('Unreviewed')).toBe(true);
    expect(isDiagnosticLogsFilterValue('Completed')).toBe(true);
    expect(isDiagnosticLogsFilterValue('Pending')).toBe(false);
  });
});
