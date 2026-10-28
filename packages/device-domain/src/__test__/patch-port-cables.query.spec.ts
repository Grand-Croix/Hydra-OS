import type { PrismaClient } from '@repo/database';
import { describe, expect, it, vi } from 'vitest';
import { countConnectedPatchPortCables } from '../patch-port-cables.query';

const client = (rows: { cables: bigint }[]) =>
  ({ $queryRaw: vi.fn().mockResolvedValue(rows) }) as unknown as Pick<PrismaClient, '$queryRaw'>;

describe('countConnectedPatchPortCables', () => {
  it('counts distinct CONNECTED cables on the front and rear ports of the device', async () => {
    const db = client([{ cables: 3n }]);

    await expect(countConnectedPatchPortCables(db, 'dev-1')).resolves.toBe(3);

    const [strings, ...values] = vi.mocked(db.$queryRaw).mock.calls[0];
    const sql = Array.from(strings as TemplateStringsArray).join('?');
    expect(sql).toContain('"FrontPort"');
    expect(sql).toContain('"RearPort"');
    expect(sql).toContain("c.status = 'CONNECTED'");
    expect(values).toEqual(['dev-1', 'dev-1']);
  });

  it('reads zero when the query returns no row', async () => {
    await expect(countConnectedPatchPortCables(client([]), 'dev-1')).resolves.toBe(0);
  });
});
