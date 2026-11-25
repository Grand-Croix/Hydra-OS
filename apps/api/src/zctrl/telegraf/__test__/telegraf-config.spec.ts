import { zoneTelegrafConfigSchema } from '@repo/monitoring-common';
import { describe, expect, it, vi } from 'vitest';
import { TelegrafConfigPublisherService } from '../telegraf-config-publisher.service';
import { TelegrafConfigReconcilerService } from '../telegraf-config-reconciler.service';

const ZONE_ROWS = [
  { zoneId: 'zone-1', key: 'telegraf.interval_seconds.icmp', value: 30 },
  { zoneId: 'zone-1', key: 'telegraf.ping_count', value: 5 },
];

function makePublisher(zones: unknown[] = [{ id: 'zone-1' }], paused: unknown[] = [], rows: unknown[] = ZONE_ROWS) {
  const prisma = {
    zone: { findMany: vi.fn().mockResolvedValue(zones) },
    zoneMonitoring: { findMany: vi.fn().mockResolvedValue(rows) },
    device: { findMany: vi.fn().mockResolvedValue(paused) },
  };
  const atomWriter = {
    writeAtomJson: vi.fn().mockResolvedValue({ written: true }),
    delKey: vi.fn().mockResolvedValue(undefined),
    readAtom: vi.fn().mockResolvedValue(null),
  };
  const events = {
    telegrafConfigChanged: vi.fn().mockResolvedValue(undefined),
    removeZone: vi.fn().mockResolvedValue(undefined),
  };
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const publisher = new TelegrafConfigPublisherService(
    prisma as never,
    atomWriter as never,
    events as never,
    logger as never,
  );
  return { publisher, prisma, atomWriter, events };
}

describe('TelegrafConfigPublisherService', () => {
  it('derives an atom the shared wire schema accepts, with paused devices grouped per zone', async () => {
    const { publisher } = makePublisher(
      [{ id: 'zone-1' }, { id: 'zone-2' }],
      [
        { id: 'dev-a', zoneId: 'zone-1' },
        { id: 'dev-b', zoneId: 'zone-1' },
      ],
    );

    const entries = await publisher.derive();

    expect(entries.map((e) => [e.zoneId, e.atom.pausedDeviceIds])).toEqual([
      ['zone-1', ['dev-a', 'dev-b']],
      ['zone-2', []],
    ]);
    expect(entries[0]?.atom.intervalsSeconds.icmp).toBe(30);
    expect(entries[0]?.atom.pingCount).toBe(5);
    expect(entries[1]?.atom.intervalsSeconds.icmp).toBeNull();
    for (const entry of entries) expect(zoneTelegrafConfigSchema.parse(entry.atom)).toEqual(entry.atom);
  });

  it('writes under the zone-global key with no ttl', async () => {
    const { publisher, atomWriter } = makePublisher();

    await publisher.publishZone('zone-1');

    expect(atomWriter.writeAtomJson).toHaveBeenCalledWith(
      'zone-1',
      'config:telegraf',
      expect.objectContaining({ pingCount: 5 }),
      zoneTelegrafConfigSchema,
      0,
      { request_id: null },
    );
  });

  it('announces a written atom so every zone controller in the zone re-reads it without polling', async () => {
    const { publisher, events } = makePublisher();
    await publisher.publishZone('zone-1');
    expect(events.telegrafConfigChanged).toHaveBeenCalledWith('zone-1');
  });

  it('does not announce when a newer write won, since that writer announces its own', async () => {
    const { publisher, atomWriter, events } = makePublisher();
    atomWriter.writeAtomJson.mockResolvedValue({ written: false, reason: 'stale' });
    await publisher.publishZone('zone-1');
    expect(events.telegrafConfigChanged).not.toHaveBeenCalled();
  });

  it('retries a lost announcement until it lands, or zone controllers would stay stale until restart', async () => {
    const { publisher, events } = makePublisher();
    events.telegrafConfigChanged.mockRejectedValueOnce(new Error('redis blip'));

    await publisher.publishZone('zone-1');
    await publisher.retryFailed();
    await publisher.retryFailed();

    expect(events.telegrafConfigChanged).toHaveBeenCalledTimes(2);
  });

  it('retries a failed publish each minute, since the drift scan only runs daily', async () => {
    const { publisher, atomWriter } = makePublisher();
    atomWriter.writeAtomJson.mockRejectedValueOnce(new Error('redis blip'));

    await publisher.publishZone('zone-1');
    await publisher.retryFailed();
    await publisher.retryFailed();

    expect(atomWriter.writeAtomJson).toHaveBeenCalledTimes(2);
  });

  it('clears the atom when the zone is gone', async () => {
    const { publisher, atomWriter } = makePublisher([]);
    await publisher.publishZone('zone-1');
    expect(atomWriter.delKey).toHaveBeenCalledWith('zone-1', 'config:telegraf');
  });

  it('closes a deleted zone event producer and drops its pending retry, so a gone zone holds no redis connection', async () => {
    const { publisher, events } = makePublisher([]);
    events.telegrafConfigChanged.mockRejectedValueOnce(new Error('redis blip'));
    await publisher.announce('zone-1');

    await publisher.publishZone('zone-1');
    await publisher.retryFailed();

    expect(events.removeZone).toHaveBeenCalledWith('zone-1');
    expect(events.telegrafConfigChanged).toHaveBeenCalledTimes(1);
  });

  it('never throws to the caller, whose own write already committed', async () => {
    const { publisher, atomWriter } = makePublisher();
    atomWriter.writeAtomJson.mockRejectedValue(new Error('redis down'));
    await expect(publisher.publishZone('zone-1')).resolves.toBeUndefined();
  });
});

function makeReconciler(keys: string[], publishedAtom: unknown) {
  const { publisher, atomWriter, events } = makePublisher();
  atomWriter.readAtom.mockResolvedValue(publishedAtom);
  const redis = { scan: vi.fn().mockResolvedValue(['0', keys]) };
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const reconciler = new TelegrafConfigReconcilerService(publisher, redis as never, logger as never);
  return { reconciler, publisher, atomWriter, events };
}

describe('TelegrafConfigReconcilerService', () => {
  it('republishes a missing atom and clears atoms of zones that no longer exist', async () => {
    const { reconciler, atomWriter } = makeReconciler(
      ['zone-gone:config:telegraf', 'zone-1:prefix:p:config:dhcp'],
      null,
    );

    await reconciler.reconcile();

    expect(atomWriter.writeAtomJson).toHaveBeenCalledWith(
      'zone-1',
      'config:telegraf',
      expect.anything(),
      expect.anything(),
      0,
      {
        request_id: null,
      },
    );
    expect(atomWriter.delKey).toHaveBeenCalledWith('zone-gone', 'config:telegraf');
  });

  it('leaves a matching atom alone so the cron is a no-op in steady state', async () => {
    const { publisher } = makePublisher();
    const [entry] = await publisher.derive();
    const { reconciler, atomWriter, events } = makeReconciler(['zone-1:config:telegraf'], entry?.atom);

    await reconciler.reconcile();

    expect(atomWriter.writeAtomJson).not.toHaveBeenCalled();
    expect(atomWriter.delKey).not.toHaveBeenCalled();
    expect(events.telegrafConfigChanged).not.toHaveBeenCalled();
  });

  // the scan only runs daily, so a zone it failed to heal joins the per-minute retry instead of waiting a day
  it('hands a zone the scan failed to republish to the per-minute retry', async () => {
    const { reconciler, atomWriter } = makeReconciler([], null);
    atomWriter.writeAtomJson
      .mockRejectedValueOnce(new Error('redis blip'))
      .mockRejectedValueOnce(new Error('redis blip'));

    await reconciler.reconcile();
    await reconciler.retryFailed();

    expect(atomWriter.writeAtomJson).toHaveBeenCalledTimes(3);
  });

  it('reruns a failed scan on the next per-minute retry rather than at the next midnight', async () => {
    const { reconciler, atomWriter } = makeReconciler([], null);
    const scan = vi.spyOn(reconciler, 'reconcile').mockRejectedValueOnce(new Error('redis down'));

    await reconciler.handleCron();
    await reconciler.retryFailed();

    expect(scan).toHaveBeenCalledTimes(2);
    expect(atomWriter.writeAtomJson).toHaveBeenCalledTimes(1);
  });

  it('skips a per-minute retry while the previous one is still running, so slow redis cannot stack passes', async () => {
    const { reconciler, publisher } = makeReconciler([], null);
    let release = () => {};
    const retry = vi
      .spyOn(publisher, 'retryFailed')
      .mockReturnValueOnce(new Promise<void>((resolve) => (release = resolve)));

    const first = reconciler.retryFailed();
    await reconciler.retryFailed();
    release();
    await first;

    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('leaves the retry to the next minute while a drift scan runs, so the two never write the same zone at once', async () => {
    const { reconciler, publisher } = makeReconciler([], null);
    let release = () => {};
    vi.spyOn(reconciler, 'reconcile').mockReturnValueOnce(new Promise<void>((resolve) => (release = resolve)));
    const retry = vi.spyOn(publisher, 'retryFailed');

    const scan = reconciler.handleCron();
    await reconciler.retryFailed();
    release();
    await scan;

    expect(retry).not.toHaveBeenCalled();
  });
});

describe('TelegrafConfigReconcilerService schedule', () => {
  it('runs the drift scan at boot so a hub restart heals atoms lost while it was down', async () => {
    const { reconciler, atomWriter } = makeReconciler([], null);

    reconciler.onApplicationBootstrap();

    await vi.waitFor(() => expect(atomWriter.writeAtomJson).toHaveBeenCalledTimes(1));
  });
});
