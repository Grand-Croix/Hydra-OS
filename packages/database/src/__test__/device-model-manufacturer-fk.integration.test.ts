import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type Prisma, type PrismaClient } from '../index.js';

const connectionString = process.env.DATABASE_URL;

const MIGRATION_SQL = readFileSync(
  new URL('../../prisma/migrations/20261015010000_device_model_manufacturer_fk/migration.sql', import.meta.url),
  'utf8',
);

const REVERT_TO_STRING_MANUFACTURER = `
  ALTER TABLE "DeviceModel" DROP CONSTRAINT "DeviceModel_manufacturerId_fkey";
  DROP INDEX "DeviceModel_manufacturerId_model_key";
  DROP INDEX "Device_deviceModelId_idx";
  ALTER TABLE "DeviceModel" ADD COLUMN "manufacturer" TEXT;
  UPDATE "DeviceModel" dm SET "manufacturer" = m."name" FROM "Manufacturer" m WHERE m."id" = dm."manufacturerId";
  ALTER TABLE "DeviceModel" DROP COLUMN "manufacturerId";
  ALTER TABLE "DeviceModel" ALTER COLUMN "manufacturer" SET NOT NULL;
  CREATE UNIQUE INDEX "DeviceModel_manufacturer_model_key" ON "DeviceModel"("manufacturer", "model");
`;

const LOCK_REPLAY_TABLES = `LOCK TABLE "Device", "DeviceModel", "Manufacturer" IN ACCESS EXCLUSIVE MODE NOWAIT`;
const LOCK_NOT_AVAILABLE = '55P03';

class Rollback extends Error {}

type LegacyModel = { manufacturer: string; model: string };

describe.skipIf(!connectionString)('device model manufacturer fk migration (shipped SQL)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function replay<T>(models: LegacyModel[], after: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await replayOnce(models, after);
      } catch (error) {
        if (attempt === 50 || !String(error).includes(LOCK_NOT_AVAILABLE)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  }

  async function replayOnce<T>(models: LegacyModel[], after: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    let result: T | undefined;
    await prisma
      .$transaction(async (tx) => {
        await tx.$executeRawUnsafe(LOCK_REPLAY_TABLES);
        await tx.$executeRawUnsafe(REVERT_TO_STRING_MANUFACTURER);
        for (const { manufacturer, model } of models) {
          await tx.$executeRawUnsafe(
            `INSERT INTO "DeviceModel" ("id", "manufacturer", "model", "updatedAt") VALUES (gen_random_uuid()::text, $1, $2, now())`,
            manufacturer,
            model,
          );
        }
        await tx.$executeRawUnsafe(MIGRATION_SQL);
        result = await after(tx);
        throw new Rollback();
      })
      .catch((error: unknown) => {
        if (!(error instanceof Rollback)) throw error;
      });
    if (result === undefined) throw new Error('replay produced no result');
    return result;
  }

  it('links case and whitespace variants to one manufacturer and reuses an existing one', async () => {
    const run = Date.now();
    const vendor = `Vendor${run}`;
    const existing = `Existing${run}`;
    const models = [`${run}-a`, `${run}-b`, `${run}-c`];
    const created = await prisma.manufacturer.create({ data: { name: existing } });

    try {
      const linked = await replay(
        [
          { manufacturer: vendor, model: models[0]! },
          { manufacturer: ` ${vendor.toUpperCase()} `, model: models[1]! },
          { manufacturer: existing.toLowerCase(), model: models[2]! },
        ],
        (tx) =>
          tx.deviceModel.findMany({
            where: { model: { in: models } },
            select: { model: true, manufacturer: { select: { id: true, name: true } } },
            orderBy: { model: 'asc' },
          }),
      );

      expect(
        linked.map(({ model, manufacturer }) => ({ model, manufacturer: manufacturer.name.toLowerCase() })),
      ).toEqual([
        { model: models[0], manufacturer: vendor.toLowerCase() },
        { model: models[1], manufacturer: vendor.toLowerCase() },
        { model: models[2], manufacturer: existing.toLowerCase() },
      ]);
      expect(linked[0]?.manufacturer.id).toBe(linked[1]?.manufacturer.id);
      expect(linked[2]?.manufacturer.id).toBe(created.id);
    } finally {
      await prisma.manufacturer.delete({ where: { id: created.id } });
    }
  });

  it('refuses models that collide once manufacturers are matched case-insensitively', async () => {
    const vendor = `Collide${Date.now()}`;

    await expect(
      replay(
        [
          { manufacturer: vendor, model: 'r740' },
          { manufacturer: vendor.toUpperCase(), model: 'r740' },
        ],
        async () => true,
      ),
    ).rejects.toThrow(/\(manufacturerId, model\) pair\(s\) collide/);
  });

  it('restricts manufacturer deletes and keys models by manufacturer and model', async () => {
    const fk = await prisma.$queryRawUnsafe<{ confdeltype: string }[]>(
      `SELECT confdeltype::text AS confdeltype FROM pg_constraint WHERE conname = 'DeviceModel_manufacturerId_fkey'`,
    );
    const index = await prisma.$queryRawUnsafe<{ indexdef: string }[]>(
      `SELECT indexdef FROM pg_indexes WHERE indexname = 'DeviceModel_manufacturerId_model_key'`,
    );

    expect(fk).toEqual([{ confdeltype: 'r' }]);
    expect(index[0]?.indexdef).toContain('UNIQUE INDEX');
    expect(index[0]?.indexdef).toContain('("manufacturerId", model)');
  });
});
