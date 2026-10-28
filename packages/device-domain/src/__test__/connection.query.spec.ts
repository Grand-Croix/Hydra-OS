import type { Prisma } from '@repo/database';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CableEnd } from '../cable-ends.query';
import { listConnectionPage, orientConnection } from '../connection.query';

function sqlText(sql: Prisma.Sql): string {
  return sql.text.replace(/\s+/g, ' ').trim();
}

function end(type: CableEnd['port']['type'], name: string): CableEnd {
  return {
    port: { id: `${name}-id`, name, type },
    interfaceType: null,
    device: { id: `${name}-device`, name: `${name}-device`, role: null },
    circuit: null,
    zone: null,
    rack: null,
  };
}

const typeOf = (cableEnd: CableEnd) => cableEnd.port.type;

describe('listConnectionPage', () => {
  const queryRaw = vi.fn();

  function lastQueries(): { page: Prisma.Sql; count: Prisma.Sql } {
    const [[page], [count]] = queryRaw.mock.calls;
    return { page, count };
  }

  beforeEach(() => {
    queryRaw.mockReset();
    queryRaw.mockResolvedValueOnce([{ id: 'c-1' }]).mockResolvedValueOnce([{ count: 1 }]);
  });

  it.each([
    ['interface', 'INTERFACE', 'INTERFACE'],
    ['console', 'CONSOLE_PORT', 'CONSOLE_SERVER_PORT'],
    ['power', 'POWER_PORT', 'POWER_OUTLET'],
  ] as const)('pins %s connections to cables joining a %s to a %s', async (kind, near, far) => {
    const result = await listConnectionPage({ $queryRaw: queryRaw }, 'org-1', kind, { page: 1 }, (row) => row.id);
    expect(result.data).toEqual(['c-1']);
    const { page, count } = lastQueries();
    for (const sql of [page, count]) {
      expect(sqlText(sql)).toContain(`tb."cableSide" = 'B' WHERE ta."cableSide" = 'A'`);
      expect(sql.values).toEqual(expect.arrayContaining([near, far, 'org-1']));
    }
  });

  it('applies the cable list filters', async () => {
    await listConnectionPage(
      { $queryRaw: queryRaw },
      null,
      'console',
      { page: 1, zoneId: 'zone-1', rackId: 'rack-1', deviceId: 'device-1', search: 'pdu' },
      (row) => row.id,
    );
    const { page } = lastQueries();
    expect(sqlText(page)).not.toContain('bool_and');
    expect(page.values).toEqual(expect.arrayContaining(['zone-1', 'rack-1', 'device-1', '%pdu%']));
  });
});

describe('orientConnection', () => {
  it('keeps the cable sides for interface connections', () => {
    const a = end('INTERFACE', 'eth0');
    const b = end('INTERFACE', 'eth1');
    expect(orientConnection('interface', a, b, typeOf)).toEqual({ near: a, far: b });
  });

  it('puts the console port near and the console server port far whatever the cable side', () => {
    const server = end('CONSOLE_SERVER_PORT', 'ttyS1');
    const port = end('CONSOLE_PORT', 'console');
    expect(orientConnection('console', server, port, typeOf)).toEqual({ near: port, far: server });
    expect(orientConnection('console', port, server, typeOf)).toEqual({ near: port, far: server });
  });

  it('keeps the outlet far when the power port end is gone', () => {
    const outlet = end('POWER_OUTLET', 'outlet-1');
    expect(orientConnection('power', outlet, null, typeOf)).toEqual({ near: null, far: outlet });
  });
});
