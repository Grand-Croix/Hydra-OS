import { Prisma } from '@repo/database';
import type { PaginationConfig } from '@repo/database/pagination';
import { describe, expect, it, vi } from 'vitest';
import { rawColumn, rawConditions, rawOrderBy, rawPage, rawPageBounds, rawTable } from '../raw-page.query';

const config: PaginationConfig = {
  searchableFields: ['name', 'description'],
  filterFields: { deviceId: 'deviceId' },
  sortableFields: { name: 'name', speed: { field: 'speed', nullsLast: true } },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
};

describe('rawTable', () => {
  it('quotes a safe table name', () => {
    expect(rawTable('ConsolePort').sql).toBe('"ConsolePort"');
  });

  it.each(['Console"Port', 'ConsolePort; DROP TABLE "Device"', ''])('rejects the unsafe table name %j', (name) => {
    expect(() => rawTable(name)).toThrow('Unsafe table name');
  });
});

describe('rawColumn', () => {
  it('quotes a safe alias and column', () => {
    expect(rawColumn('i', 'name').sql).toBe('i."name"');
  });

  it.each(['na me', 'name;--', '1name', 'name.id', 'na%me', `name"`])('rejects the column %s', (name) => {
    expect(() => rawColumn('i', name)).toThrow('Unsafe column name');
  });

  it.each(['i x', 'i;', '1i', 'i"', 'i.d'])('rejects the alias %s', (alias) => {
    expect(() => rawColumn(alias, 'name')).toThrow('Unsafe table alias');
  });
});

describe('rawConditions advanced filters', () => {
  const advanced: PaginationConfig = {
    ...config,
    advancedFilterFields: {
      zone: { prismaField: 'zone.name', type: 'string', optionalRelation: true },
      status: { prismaField: 'status', type: 'enum', allowedValues: ['ACTIVE', 'RESERVED'] },
      vid: { prismaField: 'vid', type: 'number' },
      memory: { prismaField: 'memory', type: 'number', valueMultiplier: 1024 },
      createdAt: { prismaField: 'createdAt', type: 'date' },
      enabled: { prismaField: 'enabled', type: 'boolean' },
      zoneId: { prismaField: 'zoneId', type: 'string', allowNone: true },
    },
  };
  const relations = { zone: 'z' };

  it('ors repeated eq values of one field and ands different fields', () => {
    const conditions = rawConditions('v', { filters: 'zone:eq:PHX-1|zone:eq:ash-2|vid:gte:100' }, advanced, relations);

    expect(conditions.map((c) => c.sql)).toEqual([
      'v."vid" >= ?',
      '(lower(z."name"::text) = ? OR lower(z."name"::text) = ?)',
    ]);
    expect(conditions.flatMap((c) => c.values)).toEqual([100, 'phx-1', 'ash-2']);
  });

  it('keeps rows without an optional relation on neq and drops nulls otherwise', () => {
    const [relation, enumValue] = rawConditions(
      'v',
      { filters: 'zone:neq:phx-1|status:neq:ACTIVE' },
      advanced,
      relations,
    );

    expect(relation.sql).toBe('lower(z."name"::text) IS DISTINCT FROM ?');
    expect(enumValue.sql).toBe('v."status"::text <> ?');
  });

  it('matches a multiplied number within its bucket and parses dates', () => {
    const [date, bucket] = rawConditions('v', { filters: 'memory:eq:2|createdAt:gte:2026-01-01' }, advanced, relations);

    expect(bucket.sql).toBe('((v."memory" >= ? AND v."memory" < ?))');
    expect(bucket.values).toEqual([1536, 2560]);
    expect(date.sql).toBe('v."createdAt" >= ?');
    expect(date.values).toEqual([new Date('2026-01-01')]);
  });

  it('drops unknown fields, disallowed enum values and non-numeric numbers', () => {
    expect(rawConditions('v', { filters: 'owner:eq:x|status:eq:GONE|vid:eq:abc' }, advanced, relations)).toEqual([]);
  });

  it('compares a yes/no pill with a boolean column', () => {
    const [yes] = rawConditions('v', { filters: 'enabled:eq:Yes' }, advanced, relations);
    const [notYes] = rawConditions('v', { filters: 'enabled:neq:Yes' }, advanced, relations);

    expect(yes.sql).toBe('(v."enabled" = ?)');
    expect(yes.values).toEqual([true]);
    expect(notYes.values).toEqual([false]);
  });

  it('escapes the contains pattern', () => {
    const [condition] = rawConditions('v', { filters: 'zone:contains:a%b' }, advanced, relations);

    expect(condition.sql).toBe(`z."name"::text ILIKE ? ESCAPE '\\'`);
    expect(condition.values).toEqual(['%a\\%b%']);
  });

  it('selects unset rows for eq:__none__ and negates them for neq:__none__ on an allowNone field', () => {
    const [eq] = rawConditions('v', { filters: 'zoneId:eq:__none__' }, advanced, relations);
    const [neq] = rawConditions('v', { filters: 'zoneId:neq:__none__' }, advanced, relations);

    expect(eq.sql).toBe(`((v."zoneId" IS NULL OR v."zoneId"::text = ''))`);
    expect(eq.values).toEqual([]);
    expect(neq.sql).toBe(`NOT (v."zoneId" IS NULL OR v."zoneId"::text = '')`);
  });

  it('treats __none__ as a literal value on a field that does not allow it', () => {
    const [condition] = rawConditions('v', { filters: 'zone:eq:__none__' }, advanced, relations);

    expect(condition.sql).toBe('(lower(z."name"::text) = ?)');
    expect(condition.values).toEqual(['__none__']);
  });
});

describe('rawConditions', () => {
  it('returns nothing for an empty query', () => {
    expect(rawConditions('i', {}, config)).toEqual([]);
  });

  it('binds a filter value as a parameter instead of inlining it', () => {
    const [condition] = rawConditions('i', { deviceId: "d1'; DROP TABLE x" }, config);

    expect(condition.sql).toBe('i."deviceId"::text = ?');
    expect(condition.values).toEqual(["d1'; DROP TABLE x"]);
  });

  it('skips empty filter values', () => {
    expect(rawConditions('i', { deviceId: '' }, config)).toEqual([]);
  });

  it('escapes LIKE metacharacters in the search pattern and ORs the searchable columns', () => {
    const [condition] = rawConditions('i', { search: '100%_done\\' }, config);

    expect(condition.sql).toBe(`(i."name"::text ILIKE ? ESCAPE '\\' OR i."description"::text ILIKE ? ESCAPE '\\')`);
    expect(condition.values).toEqual(['%100\\%\\_done\\\\%', '%100\\%\\_done\\\\%']);
  });
});

describe('rawConditions numeric search', () => {
  const numeric: PaginationConfig = { ...config, numericSearchFields: ['vid'] };

  it('adds an exact text match on numeric fields only for an all-digit search', () => {
    const [digits] = rawConditions('v', { search: '120' }, numeric);
    const [words] = rawConditions('v', { search: 'core' }, numeric);

    expect(digits.sql).toContain('v."vid"::text = ?');
    expect(digits.values).toContain('120');
    expect(words.sql).not.toContain('v."vid"');
  });

  it('skips the search when the config has no searchable fields', () => {
    expect(rawConditions('v', { search: 'core' }, { ...config, searchableFields: [] })).toEqual([]);
  });
});

describe('rawPage', () => {
  it('runs the page and count queries over the same scope and filters and returns the envelope', async () => {
    const $queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ id: 'a' }])
      .mockResolvedValueOnce([{ count: 51 }]);

    const result = await rawPage(
      { $queryRaw },
      {
        select: Prisma.sql`SELECT i."id"`,
        from: Prisma.sql`FROM "Interface" i`,
        alias: 'i',
        scope: [Prisma.sql`i."x" = 1`],
      },
      { page: 2, deviceId: 'd1' },
      config,
      (row: { id: string }) => row.id,
    );

    const [pageSql, countSql] = $queryRaw.mock.calls.map(([sql]) => sql.sql);
    expect(pageSql).toContain('WHERE i."x" = 1 AND i."deviceId"::text = ?');
    expect(pageSql).toContain('LIMIT ? OFFSET ?');
    expect(countSql).toBe(
      'SELECT count(*)::int AS "count" FROM "Interface" i WHERE i."x" = 1 AND i."deviceId"::text = ?',
    );
    expect(result).toEqual({ data: ['a'], meta: { page: 2, pageSize: 50, totalItems: 51, totalPages: 2 } });
  });
});

describe('rawOrderBy', () => {
  it('falls back to the default sort and appends the id tiebreaker', () => {
    expect(rawOrderBy('i', {}, config).sql).toBe('ORDER BY i."name" ASC, i."id" ASC');
  });

  it('honours an explicit sort, including nulls-last fields, and ignores unknown ones', () => {
    expect(rawOrderBy('i', { sort: 'speed:desc,bogus:asc' }, config).sql).toBe(
      'ORDER BY i."speed" DESC NULLS LAST, i."id" ASC',
    );
  });

  it('resolves a relation-path sort through the relation aliases', () => {
    expect(
      rawOrderBy('g', { sort: 'vrf:asc' }, { ...config, sortableFields: { vrf: 'vrf.name' } }, [], { vrf: 'v' }).sql,
    ).toBe('ORDER BY v."name" ASC, g."id" ASC');
    expect(() => rawOrderBy('g', { sort: 'vrf:asc' }, { ...config, sortableFields: { vrf: 'vrf.name' } })).toThrow(
      'No table alias for relation in pagination config: vrf',
    );
  });
});

describe('rawPageBounds', () => {
  it('turns page and page size into LIMIT and OFFSET binds', () => {
    expect(rawPageBounds({}, config).values).toEqual([50, 0]);
    expect(rawPageBounds({ page: 3, pageSize: 10 }, config).values).toEqual([10, 20]);
  });
});
