// Proves device effects still fan out when the audit extension reroutes the write, and that a rolled-back
// transaction does not keep the device. Needs DATABASE_URL.
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, RequestSource, ServerLifecycleStatus, ServerPowerStatus } from '@repo/database';
import type { ChangelogAuditActor } from '@repo/database/changelog-audit';
import { bindChangelogAudit } from '@repo/database/extensions/changelog-audit';
import { randomUUID } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { composeAuditedClient } from '../audited-client';

const connectionString = process.env.DATABASE_URL;
const actor: ChangelogAuditActor = {
  actorId: 'user-1',
  actorType: RequestSource.UI,
  organizationId: null,
};

describe.skipIf(!connectionString)('changelog audit composition (integration, live DB)', () => {
  const emit = vi.fn();
  const deviceIds: string[] = [];
  const changelogIds: string[] = [];
  let base: PrismaClient;

  function extend(baseClient: PrismaClient) {
    return composeAuditedClient(
      baseClient,
      {
        redisPubSub: { publish: vi.fn().mockResolvedValue(undefined) },
        statusEffectsQueue: { add: vi.fn().mockResolvedValue(undefined) },
        eventBus: { emit },
        logger: { warn: vi.fn(), error: vi.fn() },
      },
      () => actor,
    );
  }

  let client: ReturnType<typeof extend>;

  beforeAll(() => {
    base = new PrismaClient({
      adapter: bindChangelogAudit(new PrismaPg({ connectionString: connectionString ?? '' }), () => actor),
    });
    client = extend(base);
  });

  beforeEach(() => emit.mockClear());

  afterAll(async () => {
    await base.server.deleteMany({ where: { deviceId: { in: deviceIds } } });
    await base.changelog.deleteMany({ where: { pk: { in: changelogIds } } });
    await base.device.deleteMany({ where: { id: { in: deviceIds } } });
    await base.$disconnect();
  });

  async function server(powerStatus: ServerPowerStatus) {
    const created = await base.device.create({
      data: {
        name: `composition-${randomUUID()}`,
        server: { create: { lifecycleStatus: ServerLifecycleStatus.INVENTORY, powerStatus } },
      },
      select: { id: true, server: { select: { id: true } } },
    });
    const serverId = created.server?.id;
    if (serverId === undefined) throw new Error('server was not created');
    deviceIds.push(created.id);
    changelogIds.push(created.id, serverId);
    await base.changelog.deleteMany({ where: { pk: { in: [created.id, serverId] } } });
    return { deviceId: created.id, serverId };
  }

  function powerEvents(deviceId: string) {
    return emit.mock.calls.filter(
      ([event, payload]) => event === 'device.power_changed' && payload.deviceId === deviceId,
    );
  }

  function changelogForName(name: string) {
    return base.$queryRaw<Array<{ id: string }>>`
      SELECT id::text AS id FROM "Changelog" WHERE after->>'name' = ${name}
    `;
  }

  it('emits device.power_changed once and records the request actor', async () => {
    const { deviceId, serverId } = await server(ServerPowerStatus.On);

    await client.server.updateMany({ where: { deviceId }, data: { powerStatus: ServerPowerStatus.Off } });

    expect(powerEvents(deviceId)).toHaveLength(1);
    const entry = await base.changelog.findFirstOrThrow({ where: { pk: serverId, tableName: 'Server' } });
    expect(entry.actorId).toBe(actor.actorId);
    expect(entry.actorType).toBe(RequestSource.UI);
  });

  it('attributes updateManyAndReturn to the request actor', async () => {
    const { deviceId } = await server(ServerPowerStatus.On);

    const rows = await client.device.updateManyAndReturn({
      where: { id: deviceId },
      data: { name: `renamed-${randomUUID()}` },
    });

    expect(rows).toHaveLength(1);
    const entry = await base.changelog.findFirstOrThrow({ where: { pk: deviceId, tableName: 'Device' } });
    expect(entry.actorId).toBe(actor.actorId);
    expect(entry.actorType).toBe(RequestSource.UI);
  });

  it('attributes createManyAndReturn to the request actor', async () => {
    const name = `created-${randomUUID()}`;
    const rows = await client.device.createManyAndReturn({ data: [{ name }] });
    const created = rows[0];
    if (created === undefined) throw new Error('device was not created');
    deviceIds.push(created.id);
    changelogIds.push(created.id);

    expect(rows).toHaveLength(1);
    const entry = await base.changelog.findFirstOrThrow({ where: { pk: created.id, tableName: 'Device' } });
    expect(entry.actorId).toBe(actor.actorId);
    expect(entry.actorType).toBe(RequestSource.UI);
  });

  it('leaves no device when an interactive transaction rolls back', async () => {
    const name = `rollback-itx-${randomUUID()}`;

    await expect(
      client.$transaction(async (tx) => {
        await tx.device.create({ data: { name } });
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');

    expect(await base.device.findFirst({ where: { name } })).toBeNull();
    expect(await changelogForName(name)).toEqual([]);
  });

  it('rolls an array transaction back with the device write', async () => {
    const name = `rollback-batch-${randomUUID()}`;

    await expect(
      client.$transaction([client.device.create({ data: { name } }), client.$executeRaw`SELECT 1/0`]),
    ).rejects.toThrow();

    expect(await base.device.findFirst({ where: { name } })).toBeNull();
    expect(await changelogForName(name)).toEqual([]);
  });
});
