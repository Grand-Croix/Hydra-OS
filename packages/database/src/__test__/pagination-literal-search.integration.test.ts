// Proves paginateQuery matches search and contains filters literally against real Postgres.
// Seeds five users whose emails carry % _ and \, then asserts the exact rows each query returns.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient, type User } from '../index.js';
import { createPaginationConfig, paginateQuery, type ModelFieldPaths } from '../pagination/index.js';

const connectionString = process.env.DATABASE_URL;

const tag = `lit${Date.now().toString(36)}`;
const LOCAL_PARTS = ['supply5', 'pct5%x', 'suppl_y', 'supplxy', 'back\\slash'];

const cfg = createPaginationConfig<ModelFieldPaths<User>>({
  searchableFields: ['id', 'email', 'name', 'firstName', 'lastName'],
  sortableFields: { email: 'email' },
  defaultSort: [{ field: 'email', direction: 'asc' }],
  advancedFilterFields: { email: { prismaField: 'email', type: 'string' } },
});

describe.skipIf(!connectionString)('paginateQuery literal search', () => {
  let prisma: PrismaClient;
  const ids: string[] = [];

  beforeAll(async () => {
    prisma = createPrismaClient({ connectionString: connectionString! });
    for (const local of LOCAL_PARTS) {
      const user = await prisma.user.create({ data: { email: `${tag}-${local}@literal-search.test` } });
      ids.push(user.id);
    }
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  async function locals(query: { search?: string; filters?: string }): Promise<string[]> {
    const result = await paginateQuery<{ email: string }>(prisma.user, query, cfg, { where: { id: { in: ids } } });
    return result.data.map((row) => row.email.replace(`${tag}-`, '').replace('@literal-search.test', ''));
  }

  it.each([
    ['5%', ['pct5%x']],
    ['%', ['pct5%x']],
    ['suppl_', ['suppl_y']],
    ['k\\s', ['back\\slash']],
    ['supply5', ['supply5']],
  ])('returns only the rows literally containing %j', async (search, expected) => {
    expect(await locals({ search })).toEqual(expected);
  });

  it('keeps the contains filter operator literal', async () => {
    expect(await locals({ filters: 'email:contains:5%' })).toEqual(['pct5%x']);
  });
});
