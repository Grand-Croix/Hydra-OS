import { ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { DeviceRole, ServerPowerStatus } from '@repo/database';
import { Job } from 'bullmq';
import { REDIS_CLIENT } from 'src/common/redis';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  DEVICE_ATOM_SCAN_COUNT,
  DEVICE_DATA_SWEEP_PAGE_SIZE,
  DEVICE_DATA_SYNC_CHUNK_SIZE,
} from '../device-data-reconcile.types';
import { DeviceDataReconcilerCron } from '../device-data-reconciler.cron';
import { DeviceRecordPublisher, MONITORED_DEVICE_ROLES } from '../device-record-publisher.service';

const ZONE_A = '550e8400-e29b-41d4-a716-446655440042';
const ZONE_B = '550e8400-e29b-41d4-a716-446655440043';

function deviceRow(id: string, zoneId: string, role: DeviceRole | null) {
  return { id, zoneId, role, deviceModel: null, interfaces: [] };
}

function recordKey(zoneId: string, deviceId: string): string {
  return `${zoneId}:device:${deviceId}:device_record`;
}

describe('DeviceDataReconcilerCron', () => {
  let cron: DeviceDataReconcilerCron;
  let prisma: { device: { findMany: Mock } };
  let publisher: { syncDeviceDataBatch: Mock; purgeDeviceData: Mock; deleteTombstones: Mock; deleteOrphan: Mock };
  let redis: { scan: Mock };
  let logger: { debug: Mock; warn: Mock };

  async function build(env: Record<string, string> = {}): Promise<void> {
    prisma = { device: { findMany: vi.fn().mockResolvedValue([]) } };
    publisher = {
      syncDeviceDataBatch: vi.fn().mockResolvedValue({ written: 0, deleted: 0 }),
      purgeDeviceData: vi.fn().mockResolvedValue(undefined),
      deleteTombstones: vi
        .fn()
        .mockImplementation(async (_zoneId: string, ids: string[]) => ({ tornDown: ids.length, failed: 0 })),
      deleteOrphan: vi.fn().mockResolvedValue('deleted'),
    };
    redis = { scan: vi.fn().mockResolvedValue(['0', []]) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeviceDataReconcilerCron,
        { provide: PrismaClient, useValue: prisma },
        { provide: DeviceRecordPublisher, useValue: publisher },
        { provide: REDIS_CLIENT, useValue: redis },
        { provide: ConfigService, useValue: { get: (key: string) => env[key] } },
        {
          provide: `LoggerService${DeviceDataReconcilerCron.name}`,
          useValue: {
            log: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
            debug: vi.fn(),
            verbose: vi.fn(),
            setContext: vi.fn().mockReturnThis(),
          },
        },
      ],
    }).compile();

    cron = module.get(DeviceDataReconcilerCron);
    logger = module.get(`LoggerService${DeviceDataReconcilerCron.name}`);
  }

  beforeEach(async () => build());
  afterEach(() => vi.restoreAllMocks());

  it('syncs monitored-role devices batched per zone; sweep scoped, paginated, live zoned rows only', async () => {
    const zoneARows = [deviceRow('pdu-1', ZONE_A, DeviceRole.PDU), deviceRow('srv-1', ZONE_A, DeviceRole.Server)];
    const zoneBRows = [deviceRow('commission-1', ZONE_B, null)];
    prisma.device.findMany.mockResolvedValueOnce([...zoneARows, ...zoneBRows]);
    publisher.syncDeviceDataBatch.mockResolvedValue({ written: 2, deleted: 0 });

    await cron.process({} as Job);

    const syncArgs = prisma.device.findMany.mock.calls[0][0];
    expect(syncArgs.where.deletedAt).toBeNull();
    expect(syncArgs.where.zoneId).toEqual({ not: null });
    expect(syncArgs.where.OR).toEqual([{ role: { in: [...MONITORED_DEVICE_ROLES] } }, { role: null }]);
    expect(syncArgs.where.NOT).toEqual({ server: { is: { powerStatus: ServerPowerStatus.Off } } });
    expect(syncArgs.take).toBe(DEVICE_DATA_SWEEP_PAGE_SIZE);
    expect(syncArgs.orderBy).toEqual({ id: 'asc' });

    expect(publisher.syncDeviceDataBatch).toHaveBeenCalledTimes(2);
    expect(publisher.syncDeviceDataBatch).toHaveBeenCalledWith(ZONE_A, zoneARows);
    expect(publisher.syncDeviceDataBatch).toHaveBeenCalledWith(ZONE_B, zoneBRows);
  });

  it('pages the monitored sweep by cursor so large fleets never load in one query', async () => {
    const pageOne = Array.from({ length: DEVICE_DATA_SWEEP_PAGE_SIZE }, (_, i) =>
      deviceRow(`d${String(i).padStart(5, '0')}`, ZONE_A, DeviceRole.Server),
    );
    const pageTwo = [deviceRow('last-1', ZONE_A, DeviceRole.Server)];
    prisma.device.findMany.mockResolvedValueOnce(pageOne).mockResolvedValueOnce(pageTwo).mockResolvedValue([]);
    publisher.syncDeviceDataBatch.mockResolvedValue({ written: 1, deleted: 0 });

    await cron.process({} as Job);

    const secondCall = prisma.device.findMany.mock.calls[1][0];
    expect(secondCall.cursor).toEqual({ id: pageOne[pageOne.length - 1].id });
    expect(secondCall.skip).toBe(1);
    expect(publisher.syncDeviceDataBatch).toHaveBeenCalledTimes(
      Math.ceil(DEVICE_DATA_SWEEP_PAGE_SIZE / DEVICE_DATA_SYNC_CHUNK_SIZE) + 1,
    );
  });

  it('purges demoted and powered-off devices and tears down tombstones after the writes (closes the mid-sweep soft-delete race)', async () => {
    prisma.device.findMany
      .mockResolvedValueOnce([deviceRow('pdu-1', ZONE_A, DeviceRole.PDU)])
      .mockResolvedValueOnce([{ id: 'demoted-1', zoneId: ZONE_A }])
      .mockResolvedValueOnce([{ id: 'off-1', zoneId: ZONE_A }])
      .mockResolvedValueOnce([{ id: 'deleted-1', zoneId: ZONE_B }]);

    const order: string[] = [];
    publisher.syncDeviceDataBatch.mockImplementation(async () => {
      order.push('sync');
      return { written: 1, deleted: 0 };
    });
    publisher.purgeDeviceData.mockImplementation(async () => {
      order.push('purge');
    });
    publisher.deleteTombstones.mockImplementation(async (_zoneId: string, ids: string[]) => {
      order.push('teardown');
      return { tornDown: ids.length, failed: 0 };
    });

    await cron.process({} as Job);

    const poweredOffWhere = prisma.device.findMany.mock.calls[2][0].where;
    expect(poweredOffWhere.server.is.powerStatus).toBe(ServerPowerStatus.Off);
    const tombstonedWhere = prisma.device.findMany.mock.calls[3][0].where;
    expect(tombstonedWhere).toEqual({ deletedAt: { gte: expect.any(Date) }, zoneId: { not: null } });

    expect(publisher.purgeDeviceData).toHaveBeenCalledTimes(2);
    expect(publisher.purgeDeviceData).toHaveBeenCalledWith(ZONE_A, ['demoted-1']);
    expect(publisher.purgeDeviceData).toHaveBeenCalledWith(ZONE_A, ['off-1']);
    expect(publisher.deleteTombstones).toHaveBeenCalledTimes(1);
    expect(publisher.deleteTombstones).toHaveBeenCalledWith(ZONE_B, ['deleted-1']);
    expect(order).toEqual(['sync', 'purge', 'purge', 'teardown']);
    expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('2 purged, 1 torn down'));
  });

  it('counts tombstone teardown failures without gating the hourly timer', async () => {
    prisma.device.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'deleted-1', zoneId: ZONE_A }]);
    publisher.deleteTombstones.mockResolvedValueOnce({ tornDown: 0, failed: 1 });

    await cron.process({} as Job);
    expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('0 torn down'));
    expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('1 failed'));

    prisma.device.findMany.mockClear();
    await cron.process({} as Job);
    expect(prisma.device.findMany.mock.calls[1][0].where.updatedAt.gte).toBeInstanceOf(Date);
  });

  it('warns and fails the whole chunk when deleteTombstones rejects', async () => {
    prisma.device.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'deleted-1', zoneId: ZONE_A }, { id: 'deleted-2', zoneId: ZONE_A }]);
    publisher.deleteTombstones.mockRejectedValueOnce(new Error('redis down'));

    await expect(cron.process({} as Job)).resolves.toBeUndefined();

    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining(`device atom teardown failed for 2 device(s) in zone ${ZONE_A}`));
    expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('2 failed'));
  });

  it('SCANs every device atom family on the full-purge tick and diffs the ids against live rows', async () => {
    redis.scan
      .mockResolvedValueOnce(['0', [recordKey(ZONE_A, 'orphan-1')]])
      .mockResolvedValueOnce(['0', [`${ZONE_A}:device:orphan-2:pointers`]]);

    await cron.process({} as Job);

    expect(redis.scan).toHaveBeenCalledTimes(4);
    expect(redis.scan).toHaveBeenCalledWith('0', 'MATCH', '*:device:*:device_record', 'COUNT', DEVICE_ATOM_SCAN_COUNT);
    expect(redis.scan).toHaveBeenCalledWith('0', 'MATCH', '*:device:*:pointers', 'COUNT', DEVICE_ATOM_SCAN_COUNT);
    expect(redis.scan).toHaveBeenCalledWith(
      '0',
      'MATCH',
      '*:device:*:config:netplan:*',
      'COUNT',
      DEVICE_ATOM_SCAN_COUNT,
    );
    expect(redis.scan).toHaveBeenCalledWith('0', 'MATCH', '*:device:*:secrets:*', 'COUNT', DEVICE_ATOM_SCAN_COUNT);
    expect(prisma.device.findMany.mock.calls[4][0]).toEqual({
      where: { id: { in: ['orphan-1', 'orphan-2'] }, deletedAt: null },
      select: { id: true, zoneId: true },
    });
    expect(publisher.deleteOrphan).toHaveBeenCalledTimes(2);
    expect(publisher.deleteOrphan).toHaveBeenCalledWith(ZONE_A, 'orphan-1');
    expect(publisher.deleteOrphan).toHaveBeenCalledWith(ZONE_A, 'orphan-2');
    expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('2 orphan(s) withdrawn, 0 placeholder(s) kept'));
  });

  it('tears down an id found only under a netplan or secrets key when no live row claims it', async () => {
    redis.scan
      .mockResolvedValueOnce(['0', []])
      .mockResolvedValueOnce(['0', []])
      .mockResolvedValueOnce(['0', [`${ZONE_A}:device:half-1:config:netplan:live`]])
      .mockResolvedValueOnce([
        '0',
        [`${ZONE_A}:device:stale-1:secrets:bmc:user`, `${ZONE_A}:device:stale-1:secrets:console:key`],
      ]);

    await cron.process({} as Job);

    expect(prisma.device.findMany.mock.calls[4][0].where.id).toEqual({ in: ['half-1', 'stale-1'] });
    expect(publisher.deleteOrphan).toHaveBeenCalledTimes(2);
    expect(publisher.deleteOrphan).toHaveBeenCalledWith(ZONE_A, 'half-1');
    expect(publisher.deleteOrphan).toHaveBeenCalledWith(ZONE_A, 'stale-1');
  });

  it('leaves a device with a live row in the scanned zone untouched', async () => {
    redis.scan.mockResolvedValueOnce(['0', [recordKey(ZONE_A, 'live-1'), recordKey(ZONE_A, 'orphan-1')]]);
    prisma.device.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'live-1', zoneId: ZONE_A }]);

    await cron.process({} as Job);

    expect(publisher.deleteOrphan).toHaveBeenCalledTimes(1);
    expect(publisher.deleteOrphan).toHaveBeenCalledWith(ZONE_A, 'orphan-1');
  });

  it('treats a live row published under another zone as an orphan of the scanned zone', async () => {
    redis.scan.mockResolvedValueOnce(['0', [recordKey(ZONE_A, 'moved-1')]]);
    prisma.device.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'moved-1', zoneId: ZONE_B }]);

    await cron.process({} as Job);

    expect(publisher.deleteOrphan).toHaveBeenCalledWith(ZONE_A, 'moved-1');
  });

  it('groups scanned ids per zone before diffing them', async () => {
    redis.scan.mockResolvedValueOnce(['0', [recordKey(ZONE_A, 'a-1'), recordKey(ZONE_B, 'b-1'), recordKey(ZONE_A, 'a-2')]]);

    await cron.process({} as Job);

    expect(prisma.device.findMany.mock.calls[4][0].where.id).toEqual({ in: ['a-1', 'a-2'] });
    expect(prisma.device.findMany.mock.calls[5][0].where.id).toEqual({ in: ['b-1'] });
    expect(publisher.deleteOrphan).toHaveBeenCalledWith(ZONE_B, 'b-1');
  });

  it('does not SCAN on a windowed tick', async () => {
    await cron.process({} as Job);
    expect(redis.scan).toHaveBeenCalledTimes(4);

    redis.scan.mockClear();
    await cron.process({} as Job);
    expect(redis.scan).not.toHaveBeenCalled();
  });

  it('counts a placeholder record as kept rather than withdrawn', async () => {
    redis.scan.mockResolvedValueOnce(['0', [recordKey(ZONE_A, 'placeholder-1')]]);
    publisher.deleteOrphan.mockResolvedValueOnce('placeholder');

    await cron.process({} as Job);

    expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('0 orphan(s) withdrawn, 1 placeholder(s) kept'));
  });

  it('continues the sweep when one orphan teardown rejects', async () => {
    redis.scan.mockResolvedValueOnce(['0', [recordKey(ZONE_A, 'orphan-1'), recordKey(ZONE_A, 'orphan-2')]]);
    publisher.deleteOrphan.mockRejectedValueOnce(new Error('Atom envelope schema mismatch'));

    await expect(cron.process({} as Job)).resolves.toBeUndefined();

    expect(publisher.deleteOrphan).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('orphan-1'));
    expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('1 orphan(s) withdrawn'));
    expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('1 failed'));
  });

  it('skips a chunk whose live-row lookup rejects without deleting anything from it', async () => {
    redis.scan.mockResolvedValueOnce(['0', [recordKey(ZONE_A, 'orphan-1')]]);
    prisma.device.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('db down'));

    await expect(cron.process({} as Job)).resolves.toBeUndefined();

    expect(publisher.deleteOrphan).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('sweep skipped 1 device(s)'));
  });

  it('warns and skips the sweep when SCAN rejects, still marking the hourly timer', async () => {
    redis.scan.mockRejectedValueOnce(new Error('redis down'));

    await expect(cron.process({} as Job)).resolves.toBeUndefined();

    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('SCAN failed'));
    expect(publisher.deleteOrphan).not.toHaveBeenCalled();

    prisma.device.findMany.mockClear();
    await cron.process({} as Job);
    expect(prisma.device.findMany.mock.calls[1][0].where.updatedAt.gte).toBeInstanceOf(Date);
  });

  it('warns and skips a scanned key that is not a zone:device:id atom, and silently skips a lookup pointer', async () => {
    redis.scan.mockResolvedValueOnce(['0', ['garbage', `${ZONE_A}:device:lookup:mac:aa-bb`]]);

    await cron.process({} as Job);

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith('Unrecognized device atom key shape: garbage — skipping');
    expect(prisma.device.findMany).toHaveBeenCalledTimes(4);
    expect(publisher.deleteOrphan).not.toHaveBeenCalled();
  });

  it('runs a FULL demotion purge on the first tick, then windows by updatedAt until the next hourly pass', async () => {
    await cron.process({} as Job);
    const firstDemotedWhere = prisma.device.findMany.mock.calls[1][0].where;
    expect(firstDemotedWhere.role).toEqual({ not: null, notIn: [...MONITORED_DEVICE_ROLES] });
    expect(firstDemotedWhere.updatedAt).toBeUndefined();

    prisma.device.findMany.mockClear();
    await cron.process({} as Job);
    const secondDemotedWhere = prisma.device.findMany.mock.calls[1][0].where;
    expect(secondDemotedWhere.updatedAt.gte).toBeInstanceOf(Date);
  });

  it('runs a FULL powered-off purge on the first tick, then windows by server.updatedAt', async () => {
    await cron.process({} as Job);
    const firstWhere = prisma.device.findMany.mock.calls[2][0].where;
    expect(firstWhere.server.is.powerStatus).toBe(ServerPowerStatus.Off);
    expect(firstWhere.server.is.updatedAt).toBeUndefined();

    prisma.device.findMany.mockClear();
    await cron.process({} as Job);
    const secondWhere = prisma.device.findMany.mock.calls[2][0].where;
    expect(secondWhere.server.is.updatedAt.gte).toBeInstanceOf(Date);
  });

  it('keeps the full purge active until a demotion pass completes without failures', async () => {
    prisma.device.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'stranded-1', zoneId: ZONE_A }])
      .mockResolvedValueOnce([]);
    publisher.purgeDeviceData.mockRejectedValueOnce(new Error('redis down'));
    await cron.process({} as Job);

    prisma.device.findMany.mockClear();
    await cron.process({} as Job);
    expect(prisma.device.findMany.mock.calls[1][0].where.updatedAt).toBeUndefined();

    prisma.device.findMany.mockClear();
    await cron.process({} as Job);
    expect(prisma.device.findMany.mock.calls[1][0].where.updatedAt.gte).toBeInstanceOf(Date);
  });

  it('keeps the full purge active until a powered-off pass completes without failures', async () => {
    prisma.device.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'off-1', zoneId: ZONE_A }])
      .mockResolvedValueOnce([]);
    publisher.purgeDeviceData.mockRejectedValueOnce(new Error('redis down'));
    await cron.process({} as Job);

    prisma.device.findMany.mockClear();
    await cron.process({} as Job);
    expect(prisma.device.findMany.mock.calls[2][0].where.server.is.updatedAt).toBeUndefined();

    prisma.device.findMany.mockClear();
    await cron.process({} as Job);
    expect(prisma.device.findMany.mock.calls[2][0].where.server.is.updatedAt.gte).toBeInstanceOf(Date);
  });

  it('paginates the purge queries like the monitored sweep', async () => {
    await cron.process({} as Job);

    for (const call of [1, 2, 3]) {
      const args = prisma.device.findMany.mock.calls[call][0];
      expect(args.take).toBe(DEVICE_DATA_SWEEP_PAGE_SIZE);
      expect(args.orderBy).toEqual({ id: 'asc' });
      expect(args.select).toEqual({ id: true, zoneId: true });
    }
  });

  it('continues the sweep when one zone batch fails to sync', async () => {
    prisma.device.findMany
      .mockResolvedValueOnce([deviceRow('bad', ZONE_A, DeviceRole.PDU), deviceRow('good', ZONE_B, DeviceRole.Server)])
      .mockResolvedValue([]);
    publisher.syncDeviceDataBatch
      .mockRejectedValueOnce(new Error('redis down'))
      .mockResolvedValueOnce({ written: 1, deleted: 0 });

    await expect(cron.process({} as Job)).resolves.toBeUndefined();

    expect(publisher.syncDeviceDataBatch).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining(ZONE_A));
  });

  it('throws instead of silently acking a tick when disabled', async () => {
    await build({ DEVICE_DATA_RECONCILE_ENABLED: 'false' });

    await expect(cron.process({} as Job)).rejects.toThrow(/disabled/i);
    expect(prisma.device.findMany).not.toHaveBeenCalled();
  });
});
