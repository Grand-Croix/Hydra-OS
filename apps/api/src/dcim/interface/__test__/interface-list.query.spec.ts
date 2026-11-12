import { filterPills, INTERFACE_TABLE } from '@repo/device-domain';
import { Prisma } from '@repo/database';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listPortPage } from '../../connected-endpoint/port-page.query';
import { interfaceListConditions } from '../interface-list.query';
import { interfacePaginationConfig } from '../interface.pagination';

function sqlText(sql: Prisma.Sql): string {
  return sql.text.replace(/\s+/g, ' ').trim();
}

describe('interfaceListConditions', () => {
  it('reads virtual as VIRTUAL or BOND, with an untyped interface counted physical', () => {
    const [virtual] = interfaceListConditions({ kind: 'virtual' }, []);
    const [physical] = interfaceListConditions({ kind: 'physical' }, []);

    expect(sqlText(virtual)).toBe('COALESCE(p."type"::text IN ($1,$2), false)');
    expect(virtual.values).toEqual(['VIRTUAL', 'BOND']);
    expect(sqlText(physical)).toBe('NOT COALESCE(p."type"::text IN ($1,$2), false)');
  });

  it('matches has-IP through a live address and its negation', () => {
    const [hasIp] = interfaceListConditions({ hasIp: true }, []);
    const [noIp] = interfaceListConditions({ hasIp: false }, []);

    expect(sqlText(hasIp)).toBe(
      'EXISTS ( SELECT 1 FROM "IpAddress" ip WHERE ip."interfaceId" = p."id" AND ip."deletedAt" IS NULL )',
    );
    expect(sqlText(noIp)).toMatch(/^NOT EXISTS/);
  });

  it('filters by the fabric and role of the parent switch', () => {
    const conditions = interfaceListConditions({ fabric: 'east-west', switchRole: 'leaf' }, []);

    expect(conditions.map(sqlText)).toEqual(['s."fabric" = $1', 's."switchRole" = $1']);
    expect(conditions.map((sql) => sql.values)).toEqual([['east-west'], ['leaf']]);
  });

  it('reads the kind and has-IP pills', () => {
    const conditions = interfaceListConditions(
      {},
      filterPills({ filters: 'kind:eq:virtual|hasIp:eq:No|kind:eq:wireless' }),
    );

    expect(conditions.map(sqlText)).toEqual([
      '(COALESCE(p."type"::text IN ($1,$2), false))',
      'NOT EXISTS ( SELECT 1 FROM "IpAddress" ip WHERE ip."interfaceId" = p."id" AND ip."deletedAt" IS NULL )',
    ]);
  });

  it('adds nothing when no interface-only filter is set', () => {
    expect(interfaceListConditions({}, [])).toEqual([]);
  });
});

describe('listPortPage for interfaces', () => {
  const queryRaw = vi.fn();
  const run = (query: Record<string, unknown>) =>
    listPortPage({ $queryRaw: queryRaw }, INTERFACE_TABLE, 'org-1', query, interfacePaginationConfig);
  const pageSql = (): Prisma.Sql => queryRaw.mock.calls[0][0];

  beforeEach(() => {
    queryRaw.mockReset().mockResolvedValue([]);
  });

  it('pins live interfaces and sorts virtual first, then natural name, by default', async () => {
    await run({});

    expect(sqlText(pageSql())).toContain('WHERE d."supplierId" = $1 AND p."deletedAt" IS NULL');
    expect(sqlText(pageSql())).toContain(
      'ORDER BY COALESCE(p."type"::text IN ($2,$3), false) DESC, p."name" ASC, p."id" ASC',
    );
  });

  it('drops the virtual-first term when the caller picks a sort', async () => {
    await run({ sort: 'name:asc' });

    expect(sqlText(pageSql())).toContain('ORDER BY p."name" ASC, p."id" ASC');
    expect(sqlText(pageSql())).not.toContain('COALESCE');
  });

  it('counts an interface marked connected as occupied without a cable', async () => {
    await run({ occupied: true });

    expect(sqlText(pageSql())).toContain('ct."terminationId" = p."id" ) OR p."markConnected")');
  });

  it('searches the MAC address and the parent device name', async () => {
    await run({ search: 'aa:bb' });

    expect(sqlText(pageSql())).toContain(`p."macAddress"::text ILIKE $3 ESCAPE '\\'`);
    expect(sqlText(pageSql())).toContain(`d."name"::text ILIKE $8 ESCAPE '\\'`);
  });

  it('filters by the parent device model and management-only flag', async () => {
    await run({ deviceModelId: 'model-1', mgmtOnly: true });

    expect(sqlText(pageSql())).toContain('d."deviceModelId"::text = $2');
    expect(sqlText(pageSql())).toContain('p."mgmtOnly"::text = $3');
    expect(pageSql().values.slice(1, 3)).toEqual(['model-1', 'true']);
  });

  it('matches the switch, device model and flag pills through the joined relations', async () => {
    await run({ filters: 'fabric:eq:east-west|switchRole:neq:spine|deviceModel:contains:H100|enabled:eq:No' });
    const text = sqlText(pageSql());

    expect(text).toContain('LEFT JOIN "Switch" s ON s."deviceId" = d."id"');
    expect(text).toContain('lower(s."switchRole"::text) IS DISTINCT FROM $2');
    expect(text).toContain(`dm."model"::text ILIKE $3 ESCAPE '\\'`);
    expect(text).toContain('(lower(s."fabric"::text) = $4)');
    expect(text).toContain('(p."enabled" = $5)');
    expect(pageSql().values.slice(1, 5)).toEqual(['spine', '%H100%', 'east-west', false]);
  });
});
