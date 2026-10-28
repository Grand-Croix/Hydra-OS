import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)('natural name collation (integration, live DB)', () => {
  let client: pg.Client;

  beforeAll(async () => {
    client = new pg.Client({ connectionString });
    await client.connect();
  });

  afterAll(async () => {
    await client?.end().catch(() => undefined);
  });

  it('applies the natural collation to Interface.name and Cable.label', async () => {
    const { rows } = await client.query<{ table_name: string; collation_name: string }>(
      `SELECT table_name, collation_name FROM information_schema.columns
       WHERE (table_name, column_name) IN (('Interface', 'name'), ('Cable', 'label'))
       ORDER BY table_name`,
    );
    expect(rows).toEqual([
      { table_name: 'Cable', collation_name: 'natural' },
      { table_name: 'Interface', collation_name: 'natural' },
    ]);
  });

  it('orders digit runs numerically, across a page boundary', async () => {
    const names = ['swp10', 'Bank1-10', 'P10.0', 'swp2', 'Bank1-1', 'P2.0'];
    const { rows } = await client.query<{ n: string }>(
      `SELECT n FROM unnest($1::text[]) AS n ORDER BY n COLLATE "natural" LIMIT 4 OFFSET 1`,
      [names],
    );
    expect(rows.map((r) => r.n)).toEqual(['Bank1-10', 'P2.0', 'P10.0', 'swp2']);
  });
});
