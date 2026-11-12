import { createPrismaClient, Prisma, type PrismaClient } from '@repo/database';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isTransactionConflict } from '../transaction-retry';

const skip = !process.env.DATABASE_URL;
const RUN = randomUUID().slice(0, 8);

let prisma: PrismaClient;
let p: string;
let q: string;

beforeAll(async () => {
  if (skip) return;
  prisma = createPrismaClient({ connectionString: process.env.DATABASE_URL! });
  await prisma.$connect();
  p = (await prisma.device.create({ data: { name: `tx-conflict-int-${RUN}-p` } })).id;
  q = (await prisma.device.create({ data: { name: `tx-conflict-int-${RUN}-q` } })).id;
}, 60_000);

afterAll(async () => {
  if (skip) return;
  await prisma.device.deleteMany({ where: { id: { in: [p, q] } } });
  await prisma.$disconnect();
}, 60_000);

// Two transactions lock the same two rows in opposite order behind a barrier; Postgres aborts one
// with SQLSTATE 40P01. Returns that abort's error as the driver adapter surfaces it.
async function deadlock(
  lock: (tx: Parameters<Parameters<PrismaClient['$transaction']>[0]>[0], id: string) => Promise<unknown>,
) {
  let arrive!: () => void;
  let arrived = 0;
  const bothHoldFirstLock = new Promise<void>((resolve) => {
    arrive = () => {
      arrived += 1;
      if (arrived === 2) resolve();
    };
  });
  const crosswise = (first: string, second: string) =>
    prisma.$transaction(
      async (tx) => {
        await lock(tx, first);
        arrive();
        await bothHoldFirstLock;
        await lock(tx, second);
      },
      { timeout: 15_000 },
    );
  const results = await Promise.allSettled([crosswise(p, q), crosswise(q, p)]);
  const rejected = results.filter((result) => result.status === 'rejected');
  expect(rejected).toHaveLength(1);
  return rejected[0].reason;
}

// The IPAM and discovery retries and the device PATCH's 409 all hinge on this classifier, and
// adapter-pg surfaces a deadlock in a different shape for model calls and for raw queries.
describe.skipIf(skip)('isTransactionConflict on a real Postgres deadlock', () => {
  it('classifies a deadlock raised by a model call', async () => {
    const error = await deadlock((tx, id) => tx.device.update({ where: { id }, data: { nickname: RUN } }));
    expect(isTransactionConflict(error)).toBe(true);
  }, 30_000);

  it('classifies a deadlock raised by a raw FOR UPDATE query', async () => {
    const error = await deadlock((tx, id) => tx.$queryRaw`SELECT id FROM "Device" WHERE id = ${id} FOR UPDATE`);
    expect(isTransactionConflict(error)).toBe(true);
  }, 30_000);
});

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

function barrier(parties: number) {
  let arrived = 0;
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return async () => {
    arrived += 1;
    if (arrived === parties) open();
    await opened;
  };
}

// Classic serializable write skew: each transaction reads both rows, then writes the one the other read.
const readBoth = (tx: Tx) => tx.$queryRaw`SELECT id, nickname FROM "Device" WHERE id IN (${p}, ${q})`;
const serializable = <T>(work: (tx: Tx) => Promise<T>) =>
  prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15_000 });

describe.skipIf(skip)('isTransactionConflict on a real Postgres serialization failure', () => {
  // Neither write conflicts until one side commits, so Postgres aborts the other at COMMIT, which Prisma
  // passes through as a bare DriverAdapterError rather than P2034. That is what concurrent IP-range creates hit.
  it('classifies a serialization failure raised at commit', async () => {
    const bothRead = barrier(2);
    const bothWrote = barrier(2);
    const finishedWork: string[] = [];
    const skew = (write: string, label: string) =>
      serializable(async (tx) => {
        await readBoth(tx);
        await bothRead();
        await tx.device.update({ where: { id: write }, data: { nickname: `${RUN}-${label}` } });
        await bothWrote();
        finishedWork.push(label);
      });

    const results = await Promise.allSettled([skew(p, 'a'), skew(q, 'b')]);
    const rejected = results.filter((result) => result.status === 'rejected');

    expect(rejected).toHaveLength(1);
    expect(finishedWork.sort()).toEqual(['a', 'b']);
    expect(isTransactionConflict(rejected[0].reason)).toBe(true);
  }, 30_000);

  it('classifies a serialization failure raised by a raw write after the other side committed', async () => {
    const bothRead = barrier(2);
    const first = serializable(async (tx) => {
      await readBoth(tx);
      await bothRead();
      await tx.device.update({ where: { id: p }, data: { nickname: `${RUN}-first` } });
    });
    const second = serializable(async (tx) => {
      await readBoth(tx);
      await bothRead();
      await first;
      await tx.$executeRaw`UPDATE "Device" SET nickname = ${`${RUN}-second`} WHERE id = ${q}`;
    });

    await first;
    const error = await second.then(
      () => null,
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect(isTransactionConflict(error)).toBe(true);
  }, 30_000);
});
