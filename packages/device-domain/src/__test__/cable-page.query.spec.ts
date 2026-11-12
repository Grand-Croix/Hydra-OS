import { Prisma } from '@repo/database';
import type { PaginationQuery } from '@repo/database/pagination';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type CableListFilters, listCablePage } from '../cable-ends.query';

const supplierId = 'org-1';

function sqlText(sql: Prisma.Sql): string {
  return sql.text.replace(/\s+/g, ' ').trim();
}

describe('listCablePage', () => {
  const queryRaw = vi.fn();
  const run = (
    query: Omit<PaginationQuery, 'page'> & CableListFilters,
    scope: string | null = supplierId,
    tagged?: Prisma.Sql,
  ) => listCablePage({ $queryRaw: queryRaw }, scope, { page: 1, ...query }, (row) => row.id, tagged);

  function lastQueries(): { page: Prisma.Sql; count: Prisma.Sql } {
    const [[page], [count]] = queryRaw.mock.calls;
    return { page, count };
  }

  beforeEach(() => {
    queryRaw.mockReset();
    queryRaw.mockResolvedValueOnce([{ id: 'c-2' }, { id: 'c-1' }]).mockResolvedValueOnce([{ count: 42 }]);
  });

  it('maps the page rows in database order and reports the total', async () => {
    const result = await run({ pageSize: 20 });
    expect(result.data).toEqual(['c-2', 'c-1']);
    expect(result.meta.totalItems).toBe(42);
  });

  it('scopes both queries to cables whose every termination is on the supplier devices', async () => {
    await run({ pageSize: 20 });
    const { page, count } = lastQueries();
    for (const sql of [page, count]) {
      expect(sqlText(sql)).toContain('c."id" IN (');
      expect(sqlText(sql)).toContain(
        'HAVING bool_and(COALESCE(d."supplierId", circ."organizationId") IS NOT DISTINCT FROM',
      );
      expect(sql.values).toContain(supplierId);
    }
  });

  it('drops the ownership pin in the admin scope', async () => {
    await run({ pageSize: 20 }, null);
    const { page } = lastQueries();
    expect(sqlText(page)).not.toContain('bool_and');
    expect(sqlText(page)).toContain('WHERE c."deletedAt" IS NULL');
  });

  it('pages with LIMIT/OFFSET from page and pageSize', async () => {
    await run({ page: 3, pageSize: 25 });
    const { page } = lastQueries();
    expect(sqlText(page)).toMatch(/LIMIT \$\d+ OFFSET \$\d+/);
    expect(page.values.slice(-2)).toEqual([25, 50]);
  });

  it('sorts by label with unlabeled cables last by default', async () => {
    await run({});
    const { page } = lastQueries();
    expect(sqlText(page)).toContain('ORDER BY c."label" ASC NULLS LAST, c."id" ASC');
    expect(page.values.slice(-2)).toEqual([50, 0]);
  });

  it('applies whitelisted sorts and ignores unknown ones', async () => {
    await run({ sort: 'label:asc,bogus:desc,status:desc' });
    const { page } = lastQueries();
    expect(sqlText(page)).toContain('ORDER BY c."label" ASC NULLS LAST, c."status" DESC, c."id" ASC');
    expect(sqlText(page)).not.toContain('bogus');
  });

  it('filters by the configured filter fields as text comparisons', async () => {
    await run({ status: 'PLANNED', type: 'CAT6' });
    const { page, count } = lastQueries();
    expect(sqlText(page)).toContain('c."status"::text = $');
    expect(sqlText(page)).toContain('c."type"::text = $');
    expect(page.values).toEqual(expect.arrayContaining(['PLANNED', 'CAT6']));
    expect(count.values).toEqual(expect.arrayContaining(['PLANNED', 'CAT6']));
  });

  it('searches label, description and the device on either end with escaped LIKE wildcards', async () => {
    await run({ search: 'a%b_c\\d' });
    const { page } = lastQueries();
    expect(sqlText(page)).toContain('(c."label" ILIKE $');
    expect(sqlText(page)).toContain('OR c."description" ILIKE $');
    expect(sqlText(page)).toContain('d.name ILIKE $');
    expect(page.values.filter((value) => value === '%a\\%b\\_c\\\\d%')).toHaveLength(3);
  });

  it('matches a device on either end of the cable', async () => {
    await run({ deviceId: 'dev-1' });
    const { page } = lastQueries();
    const text = sqlText(page);
    expect(text).toContain('e."deviceId" = $');
    expect(text).not.toMatch(/e\."cableSide" = 'A'/);
    expect(page.values).toContain('dev-1');
  });

  it('filters by the zone and rack of a device on either end', async () => {
    await run({ zoneId: 'zone-1', rackId: 'rack-1' });
    const text = sqlText(lastQueries().page);
    expect(text).toContain('d."zoneId" = $');
    expect(text).toContain('ra."rackId" = $');
  });

  it('finds cables with fewer than two terminations', async () => {
    await run({ unterminated: true });
    expect(sqlText(lastQueries().page)).toContain(
      'c."id" NOT IN (SELECT "cableId" FROM "CableTermination" GROUP BY "cableId" HAVING count(*) >= 2)',
    );
  });

  it('finds cables whose interface ends differ in type', async () => {
    await run({ typeMismatch: true });
    const text = sqlText(lastQueries().page);
    expect(text).toContain('ia.type <> ib.type');
    expect(text).not.toContain('NOT IN');
  });

  it('excludes type mismatches when the flag is false', async () => {
    await run({ typeMismatch: false });
    expect(sqlText(lastQueries().page)).toContain('c."id" NOT IN (');
  });

  it('keeps cables in the caller tag subquery', async () => {
    await run({}, supplierId, Prisma.sql`SELECT 'tagged-cable'`);
    expect(sqlText(lastQueries().page)).toContain(`c."id" IN (SELECT 'tagged-cable')`);
  });

  it('reads zone, device and flag pills from the filters param', async () => {
    await run({ filters: 'zone:eq:Lab|zone:eq:DFW|device:contains:leaf|unterminated:eq:Yes|status:eq:PLANNED' });
    const { page } = lastQueries();
    const text = sqlText(page);
    expect(text).toContain('lower(z.name) = $');
    expect(text.split('JOIN "Zone" z')).toHaveLength(3);
    expect(text).toContain(') OR c."id" IN (');
    expect(text).toContain('d.name ILIKE $');
    expect(text).toContain('HAVING count(*) >= 2');
    expect(page.values).toEqual(expect.arrayContaining(['lab', 'dfw', '%leaf%', 'PLANNED']));
  });

  it('negates a not-equals pill', async () => {
    await run({ filters: 'rack:neq:R1' });
    expect(sqlText(lastQueries().page)).toContain('NOT (c."id" IN (');
  });

  it('never interpolates ids into the statement', async () => {
    await run({ pageSize: 20 });
    const { page, count } = lastQueries();
    expect(page.values).toEqual([supplierId, 20, 0]);
    expect(count.values).toEqual([supplierId]);
  });
});
