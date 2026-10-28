import { PrefixListQuerySchema } from '@repo/api-client';
import { Prisma } from '@repo/database';
import { ContextService } from 'src/common/context/context.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { PrefixRepository } from '../prefix.repository';

const ORG_ID = 'org-1';
const ZONE_ID = '3f0c1f4e-8a5b-4c2d-9e7f-1a2b3c4d5e6f';
const PARENT_ID = '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const TAG_ID = '5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a';

describe('PrefixRepository.listPrefixes', () => {
  let queryRaw: Mock<(sql: Prisma.Sql) => Promise<unknown[]>>;
  let repo: PrefixRepository;

  beforeEach(() => {
    queryRaw = vi.fn(
      (sql: Prisma.Sql): Promise<unknown[]> => Promise.resolve(sql.sql.includes('AS "count"') ? [{ count: 0 }] : []),
    );
    const prisma = Object.create(PrismaClient.prototype, { $queryRaw: { value: queryRaw } });
    const contextService = Object.create(ContextService.prototype, { organizationId: { value: ORG_ID } });
    repo = new PrefixRepository(prisma, contextService);
  });

  function pageQuery(): Prisma.Sql {
    const call = queryRaw.mock.calls.find(([sql]) => !sql.sql.includes('AS "count"'));
    if (!call) throw new Error('page query not issued');
    return call[0];
  }

  it('matches prefixes with no zone when zoneId is the literal null', async () => {
    await repo.listPrefixes(PrefixListQuerySchema.parse({ zoneId: 'null' }));

    const sql = pageQuery();
    expect(sql.sql).toContain('p."zoneId" IS NULL');
    expect(sql.sql).not.toContain('p."zoneId" = ?');
    expect(sql.values).not.toContain('null');
  });

  it('binds the zone id when zoneId is a uuid', async () => {
    await repo.listPrefixes(PrefixListQuerySchema.parse({ zoneId: ZONE_ID }));

    const sql = pageQuery();
    expect(sql.sql).toContain('p."zoneId" = ?');
    expect(sql.sql).not.toContain('p."zoneId" IS NULL');
    expect(sql.values).toContain(ZONE_ID);
  });

  it('leaves the zone unfiltered when zoneId is omitted', async () => {
    await repo.listPrefixes(PrefixListQuerySchema.parse({}));

    expect(pageQuery().sql).not.toContain('"zoneId" =');
    expect(pageQuery().sql).not.toContain('"zoneId" IS NULL');
  });

  it('matches prefixes containing the address when contains is set', async () => {
    await repo.listPrefixes(PrefixListQuerySchema.parse({ contains: '10.0.1.5' }));

    const sql = pageQuery();
    expect(sql.sql).toContain('p.prefix >>= ?::inet');
    expect(sql.values).toContain('10.0.1.5');
  });

  it('matches prefixes strictly inside the parent when withinPrefixId is set', async () => {
    await repo.listPrefixes(PrefixListQuerySchema.parse({ withinPrefixId: PARENT_ID }));

    const sql = pageQuery();
    expect(sql.sql).toContain('p.prefix << w.prefix');
    expect(sql.values).toContain(PARENT_ID);
  });

  it('matches prefixes carrying every tag when tagId is set', async () => {
    await repo.listPrefixes(PrefixListQuerySchema.parse({ tagId: [TAG_ID] }));

    const sql = pageQuery();
    expect(sql.sql).toContain('p.id IN');
    expect(sql.values).toEqual(expect.arrayContaining(['PREFIX', TAG_ID]));
  });

  it('applies the same filters to the count query', async () => {
    await repo.listPrefixes(PrefixListQuerySchema.parse({ zoneId: 'null', contains: '10.0.1.5' }));

    const count = queryRaw.mock.calls.find(([sql]) => sql.sql.includes('AS "count"'));
    expect(count?.[0].sql).toContain('p."zoneId" IS NULL');
    expect(count?.[0].sql).toContain('p.prefix >>= ?::inet');
    expect(count?.[0].values).toEqual(expect.arrayContaining([ORG_ID, '10.0.1.5']));
  });
});
