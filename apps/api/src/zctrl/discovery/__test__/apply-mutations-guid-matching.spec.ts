import type { LoggerService } from 'src/logger/logger.service';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMutations } from '../apply-mutations';
import type { InterfaceUpsert } from '../collectors/collector.types';

const DEVICE_ID = 'device-a';
const OTHER_DEVICE_ID = 'device-b';

interface Row {
  id: string;
  deviceId: string;
  name: string;
  guid: string | null;
  type: string | null;
  linkType: string | null;
  description: string | null;
  deletedAt: Date | null;
}

interface GuidIn {
  in: string[];
}

interface Where {
  deviceId?: string | { not: string };
  name?: string;
  guid?: GuidIn;
  id?: { not: string };
  deletedAt?: null;
}

const guidMatches = (row: Row, filter: GuidIn | undefined) =>
  filter === undefined || (row.guid !== null && filter.in.some((g) => g.toLowerCase() === row.guid?.toLowerCase()));

const deviceMatches = (row: Row, filter: Where['deviceId']) =>
  filter === undefined || (typeof filter === 'string' ? row.deviceId === filter : row.deviceId !== filter.not);

const matches = (row: Row, where: Where) =>
  row.deletedAt === null &&
  deviceMatches(row, where.deviceId) &&
  (where.name === undefined || row.name === where.name) &&
  guidMatches(row, where.guid) &&
  (where.id === undefined || row.id !== where.id.not);

const makeHarness = (seed: Array<Partial<Row> & Pick<Row, 'id' | 'name'>>) => {
  const rows: Row[] = seed.map((row) => ({
    deviceId: DEVICE_ID,
    guid: null,
    type: null,
    linkType: null,
    description: null,
    deletedAt: null,
    ...row,
  }));
  let seq = 0;
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), verbose: vi.fn() };
  const tx = {
    interface: {
      findFirst: vi.fn(async ({ where }: { where: Where }) => rows.find((row) => matches(row, where)) ?? null),
      findMany: vi.fn(async ({ where }: { where: Where }) =>
        rows.filter((row) => matches(row, where)).map((row) => ({ ...row, device: { name: row.deviceId } })),
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
        const row = rows.find((r) => r.id === where.id)!;
        for (const [key, value] of Object.entries(data)) {
          if (value !== undefined) Object.assign(row, { [key]: value });
        }
        return { id: row.id };
      }),
      create: vi.fn(async ({ data }: { data: Partial<Row> & { name: string } }) => {
        const row: Row = {
          id: `iface-${++seq}`,
          deviceId: DEVICE_ID,
          guid: null,
          type: null,
          linkType: null,
          description: null,
          deletedAt: null,
          ...data,
        };
        rows.push(row);
        return { id: row.id };
      }),
    },
  };
  const prisma = {
    $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
  } as unknown as PrismaClient;
  const apply = (interfaces: InterfaceUpsert[]) =>
    applyMutations(prisma, DEVICE_ID, { upserts: { interfaces } }, logger as unknown as LoggerService);
  const byId = (id: string) => rows.find((row) => row.id === id)!;
  return { rows, tx, apply, byId, logger };
};

const port = (name: string, guid: string | null): InterfaceUpsert => ({
  name,
  guid,
  linkType: 'INFINIBAND',
  keepStoredValues: true,
});

const A = 'a088:c203:00e1:000a';
const B = 'a088:c203:00e1:000b';
const C = 'a088:c203:00e1:000c';

describe('applyMutations InfiniBand row matching', () => {
  let harness: ReturnType<typeof makeHarness>;

  beforeEach(() => {
    harness = makeHarness([
      { id: 'row-a', name: 'mlx5_0', guid: A, description: 'leaf-1 port 1' },
      { id: 'row-b', name: 'mlx5_1', guid: B, description: 'leaf-1 port 2' },
    ]);
  });

  it('follows the GUID when the driver renumbers two ports', async () => {
    const result = await harness.apply([port('mlx5_0', B), port('mlx5_1', A)]);

    expect(harness.byId('row-a')).toMatchObject({ name: 'mlx5_1', guid: A, description: 'leaf-1 port 1' });
    expect(harness.byId('row-b')).toMatchObject({ name: 'mlx5_0', guid: B, description: 'leaf-1 port 2' });
    expect(harness.rows).toHaveLength(2);
    expect(result.issues).toEqual([]);
  });

  it('shifts existing rows when a new card takes the first name', async () => {
    await harness.apply([port('mlx5_0', C), port('mlx5_1', A), port('mlx5_2', B)]);

    expect(harness.byId('row-a')).toMatchObject({ name: 'mlx5_1', guid: A });
    expect(harness.byId('row-b')).toMatchObject({ name: 'mlx5_2', guid: B });
    expect(harness.rows.find((row) => row.guid === C)).toMatchObject({ name: 'mlx5_0' });
    expect(harness.rows).toHaveLength(3);
  });

  it('keeps matching by name and records the change when a port reports a GUID nobody else holds', async () => {
    const result = await harness.apply([port('mlx5_0', C), port('mlx5_1', B)]);

    expect(harness.byId('row-a')).toMatchObject({ name: 'mlx5_0', guid: C });
    expect(result.issues).toEqual([
      { code: 'GUID_CHANGED', severity: 'WARN', detail: expect.stringContaining(`guid changed ${A} -> ${C}`) },
    ]);
    expect(harness.logger.warn).toHaveBeenCalledWith(expect.stringContaining(`guid changed ${A} -> ${C}`));
  });

  it('writes to the GUID row under its stored name when the live name belongs to a port not reported', async () => {
    const result = await harness.apply([port('mlx5_0', B)]);

    expect(harness.byId('row-a')).toMatchObject({ name: 'mlx5_0', guid: A });
    expect(harness.byId('row-b')).toMatchObject({ name: 'mlx5_1', guid: B, linkType: 'INFINIBAND' });
    expect(result.issues).toEqual([
      { code: 'NAME_HELD', severity: 'WARN', detail: expect.stringContaining('stored on mlx5_1') },
    ]);
  });

  it('never writes one GUID onto two rows when a report repeats it', async () => {
    await harness.apply([port('mlx5_0', A), port('mlx5_1', A)]);

    expect(harness.byId('row-a').guid).toBe(A);
    expect(harness.byId('row-b').guid).toBe(B);
    expect(harness.logger.warn).toHaveBeenCalledWith(expect.stringContaining('repeats GUID'));
  });

  it('clears the GUID from a live row on another device and records the move', async () => {
    harness = makeHarness([
      { id: 'row-a', name: 'mlx5_0', guid: null },
      { id: 'stale', deviceId: OTHER_DEVICE_ID, name: 'mlx5_3', guid: A },
      { id: 'gone', deviceId: OTHER_DEVICE_ID, name: 'mlx5_4', guid: A, deletedAt: new Date() },
    ]);

    const result = await harness.apply([port('mlx5_0', A)]);

    expect(harness.byId('row-a').guid).toBe(A);
    expect(harness.byId('stale').guid).toBeNull();
    expect(harness.byId('gone').guid).toBe(A);
    expect(result.issues).toEqual([
      {
        code: 'GUID_MOVED',
        severity: 'WARN',
        detail: expect.stringContaining(`still on mlx5_3 of device ${OTHER_DEVICE_ID}`),
      },
    ]);
  });

  it('never matches by GUID outside the keep-stored path', async () => {
    await harness.apply([{ name: 'mlx5_0', guid: B, linkType: 'INFINIBAND' }]);

    expect(harness.byId('row-a')).toMatchObject({ name: 'mlx5_0', guid: B });
    expect(harness.byId('row-b')).toMatchObject({ name: 'mlx5_1', guid: B });
    expect(harness.tx.interface.findMany).not.toHaveBeenCalled();
  });
});
