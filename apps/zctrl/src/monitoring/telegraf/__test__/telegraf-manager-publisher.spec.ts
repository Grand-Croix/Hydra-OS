import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getMonitoringTierTracker, resetMonitoringTierTrackerForTests } from '../../common/monitoring-tier';
import type { TelegrafManagerPublisherConfig } from '../../monitoring.config';
import type { OwnedDevice } from '../owned-device.types';
import type { OwnedDevicesProvider } from '../telegraf-manager-publisher.service';
import { TelegrafManagerPublisherService } from '../telegraf-manager-publisher.service';

const CONFIG: TelegrafManagerPublisherConfig = {
  managerUrl: 'http://mgr:18090',
  pushIntervalSeconds: 10,
  snapshotEveryTicks: 100,
  timeoutMs: 5000,
  timing: {
    activeDeviceRescanMs: 1_800_000,
    unresolvedRetryMs: 60_000,
    snmpProbeMs: 60_000,
    stateRefreshMs: 300_000,
    stateTtlMs: 900_000,
    halfOpenCooldownMs: 300_000,
    targetRefreshMs: 300_000,
  },
  tierThresholds: { degradeAfter: 2, unauthorizedAfter: 3, suspendAfter: 3, recoverSuccesses: 3 },
};

const logger = { info: vi.fn(), warning: vi.fn() };
const fetchMock = vi.fn();

function resolverReturning(...sets: OwnedDevice[][]): OwnedDevicesProvider {
  const queue = [...sets];
  return { listOwned: vi.fn(async () => queue.shift() ?? []) };
}

function make(resolver: OwnedDevicesProvider): TelegrafManagerPublisherService {
  return new TelegrafManagerPublisherService(resolver, CONFIG, logger, '');
}

function calls(): Array<{ method: string; url: string; body: unknown }> {
  return fetchMock.mock.calls.map(([url, init]) => ({
    method: init.method,
    url,
    body: init.body === undefined ? undefined : JSON.parse(init.body),
  }));
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ status: 204 });
  vi.stubGlobal('fetch', fetchMock);
  logger.info.mockReset();
  logger.warning.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('TelegrafManagerPublisherService', () => {
  it('does not push an empty set before the zone controller has warmed', async () => {
    await make(resolverReturning([])).tick();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pushes a full snapshot on the first tick with devices', async () => {
    await make(resolverReturning([{ device_id: 'a' }, { device_id: 'b' }])).tick();
    expect(calls()).toEqual([
      {
        method: 'PUT',
        url: 'http://mgr:18090/api/targets',
        body: { devices: [{ device_id: 'a' }, { device_id: 'b' }] },
      },
    ]);
  });

  it('pushes a per-device PUT (without device_id in body) when a device changes', async () => {
    const publisher = make(
      resolverReturning(
        [{ device_id: 'a' }, { device_id: 'b', sensors_disabled: false }],
        [{ device_id: 'a' }, { device_id: 'b', sensors_disabled: true }],
      ),
    );
    await publisher.tick();
    fetchMock.mockClear();
    await publisher.tick();
    expect(calls()).toEqual([
      { method: 'PUT', url: 'http://mgr:18090/api/targets/b', body: { sensors_disabled: true } },
    ]);
  });

  it('pushes a DELETE when a device leaves the owned set', async () => {
    const publisher = make(resolverReturning([{ device_id: 'a' }, { device_id: 'b' }], [{ device_id: 'a' }]));
    await publisher.tick();
    fetchMock.mockClear();
    await publisher.tick();
    expect(calls()).toEqual([{ method: 'DELETE', url: 'http://mgr:18090/api/targets/b', body: undefined }]);
  });

  it('does nothing when the owned set is unchanged between delta ticks', async () => {
    const publisher = make(resolverReturning([{ device_id: 'a' }], [{ device_id: 'a' }]));
    await publisher.tick();
    fetchMock.mockClear();
    await publisher.tick();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws on a non-2xx delta push and forces a full snapshot on the next tick', async () => {
    const publisher = make(
      resolverReturning(
        [{ device_id: 'a' }, { device_id: 'b' }],
        [{ device_id: 'a' }, { device_id: 'b', sensors_disabled: true }],
        [{ device_id: 'a' }, { device_id: 'b', sensors_disabled: true }],
      ),
    );
    await publisher.tick();
    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce({ status: 503 });
    await expect(publisher.tick()).rejects.toThrow('503');
    fetchMock.mockClear();
    await publisher.tick();
    expect(calls()).toEqual([
      {
        method: 'PUT',
        url: 'http://mgr:18090/api/targets',
        body: { devices: [{ device_id: 'a' }, { device_id: 'b', sensors_disabled: true }] },
      },
    ]);
  });

  it('retries the snapshot when the snapshot push itself fails', async () => {
    const publisher = make(resolverReturning([{ device_id: 'a' }], [{ device_id: 'a' }]));
    fetchMock.mockResolvedValueOnce({ status: 500 });
    await expect(publisher.tick()).rejects.toThrow('500');
    fetchMock.mockClear();
    await publisher.tick();
    expect(calls()).toEqual([
      { method: 'PUT', url: 'http://mgr:18090/api/targets', body: { devices: [{ device_id: 'a' }] } },
    ]);
  });

  describe('zone telegraf config', () => {
    const ZONE = { pausedDeviceIds: ['a'] };

    it('hands the resolver zone timings, falling back to the zctrl env value for each one the zone leaves unset', async () => {
      const resolver = resolverReturning([{ device_id: 'a' }]);
      const zoneConfig = {
        read: vi.fn().mockResolvedValue({ activeDeviceRescanSeconds: 600, unresolvedRetrySeconds: null }),
      };
      await new TelegrafManagerPublisherService(resolver, CONFIG, logger, '', { zoneConfig }).tick();
      expect(resolver.listOwned).toHaveBeenCalledWith({ ...CONFIG.timing, activeDeviceRescanMs: 600_000 });
    });

    it('stops the snmp probe in a zone that switched snmp collection off, so no device is polled at all', async () => {
      const resolver = resolverReturning([{ device_id: 'a' }]);
      const zoneConfig = { read: vi.fn().mockResolvedValue({ snmpProbeSeconds: 30, disabledSources: ['snmp'] }) };
      await new TelegrafManagerPublisherService(resolver, CONFIG, logger, '', { zoneConfig }).tick();
      expect(resolver.listOwned).toHaveBeenCalledWith({ ...CONFIG.timing, snmpProbeMs: null });
    });

    it('keeps probing snmp on the zone interval when the zone switched off only another source', async () => {
      const resolver = resolverReturning([{ device_id: 'a' }]);
      const zoneConfig = { read: vi.fn().mockResolvedValue({ snmpProbeSeconds: 30, disabledSources: ['ipmi'] }) };
      await new TelegrafManagerPublisherService(resolver, CONFIG, logger, '', { zoneConfig }).tick();
      expect(resolver.listOwned).toHaveBeenCalledWith({ ...CONFIG.timing, snmpProbeMs: 30_000 });
    });

    it('applies zone tier thresholds to the zctrl tracker, keeping the env value for each one left unset', async () => {
      resetMonitoringTierTrackerForTests();
      const resolver = resolverReturning([{ device_id: 'a' }]);
      const zoneConfig = { read: vi.fn().mockResolvedValue({ suspendAfter: 1, degradeAfter: null }) };
      await new TelegrafManagerPublisherService(resolver, CONFIG, logger, '', { zoneConfig }).tick();
      getMonitoringTierTracker().record('pdu', 'unreachable', 0);
      expect(getMonitoringTierTracker().tierOf('pdu', 0, 300_000)).toBe('suspended');
      resetMonitoringTierTrackerForTests();
    });

    it('drops only a malformed zone timing, keeping the env value for it and the zone value for the rest', async () => {
      const resolver = resolverReturning([{ device_id: 'a' }]);
      const zoneConfig = { read: vi.fn().mockResolvedValue({ activeDeviceRescanSeconds: -5, snmpProbeSeconds: 30 }) };
      await new TelegrafManagerPublisherService(resolver, CONFIG, logger, '', { zoneConfig }).tick();
      expect(resolver.listOwned).toHaveBeenCalledWith({ ...CONFIG.timing, snmpProbeMs: 30_000 });
    });

    it('forwards the zone atom value on snapshots so hub settings reach the manager', async () => {
      const zoneConfig = { read: vi.fn().mockResolvedValue(ZONE) };
      await new TelegrafManagerPublisherService(resolverReturning([{ device_id: 'a' }]), CONFIG, logger, '', {
        zoneConfig,
      }).tick();
      expect(calls()[0]?.body).toEqual({ devices: [{ device_id: 'a' }], zone_config: ZONE });
    });

    it('omits it when unpublished or unreadable, so the manager keeps its last settings and targets still flow', async () => {
      const unpublished = { read: vi.fn().mockResolvedValue(null) };
      const broken = { read: vi.fn().mockRejectedValue(new Error('bad envelope')) };
      await new TelegrafManagerPublisherService(resolverReturning([{ device_id: 'a' }]), CONFIG, logger, '', {
        zoneConfig: unpublished,
      }).tick();
      await new TelegrafManagerPublisherService(resolverReturning([{ device_id: 'a' }]), CONFIG, logger, '', {
        zoneConfig: broken,
      }).tick();
      expect(calls().map((c) => c.body)).toEqual([
        { devices: [{ device_id: 'a' }] },
        { devices: [{ device_id: 'a' }] },
      ]);
      expect(logger.warning).toHaveBeenCalledWith(expect.stringContaining('bad envelope'), expect.anything());
    });

    it('does not read redis on diff ticks', async () => {
      const zoneConfig = { read: vi.fn().mockResolvedValue(ZONE) };
      const publisher = new TelegrafManagerPublisherService(
        resolverReturning([{ device_id: 'a' }], [{ device_id: 'a' }, { device_id: 'b' }]),
        CONFIG,
        logger,
        '',
        { zoneConfig },
      );
      await publisher.tick();
      await publisher.tick();
      expect(zoneConfig.read).toHaveBeenCalledTimes(1);
    });

    it('reuses the cached value on later snapshots so a restarted manager recovers it without a redis read', async () => {
      const zoneConfig = { read: vi.fn().mockResolvedValue(ZONE) };
      const publisher = new TelegrafManagerPublisherService(
        resolverReturning([{ device_id: 'a' }], [{ device_id: 'a' }]),
        { ...CONFIG, snapshotEveryTicks: 1 },
        logger,
        '',
        { zoneConfig },
      );

      await publisher.tick();
      await publisher.tick();

      expect(zoneConfig.read).toHaveBeenCalledTimes(1);
      expect(calls().map((c) => c.body)).toEqual([
        { devices: [{ device_id: 'a' }], zone_config: ZONE },
        { devices: [{ device_id: 'a' }], zone_config: ZONE },
      ]);
    });

    it('re-reads and pushes a snapshot on the next tick after a hub announcement', async () => {
      const updated = { pausedDeviceIds: [] };
      const zoneConfig = { read: vi.fn().mockResolvedValueOnce(ZONE).mockResolvedValueOnce(updated) };
      const publisher = new TelegrafManagerPublisherService(
        resolverReturning([{ device_id: 'a' }], [{ device_id: 'a' }]),
        CONFIG,
        logger,
        '',
        { zoneConfig },
      );

      await publisher.tick();
      publisher.onZoneConfigChanged();
      await publisher.tick();

      expect(calls().map((c) => c.body)).toEqual([
        { devices: [{ device_id: 'a' }], zone_config: ZONE },
        { devices: [{ device_id: 'a' }], zone_config: updated },
      ]);
    });

    it('retries a failed read on the next snapshot instead of waiting for another announcement', async () => {
      const zoneConfig = { read: vi.fn().mockRejectedValueOnce(new Error('redis blip')).mockResolvedValueOnce(ZONE) };
      const publisher = new TelegrafManagerPublisherService(
        resolverReturning([{ device_id: 'a' }], [{ device_id: 'a' }]),
        { ...CONFIG, snapshotEveryTicks: 1 },
        logger,
        '',
        { zoneConfig },
      );

      await publisher.tick();
      await publisher.tick();

      expect(calls().map((c) => c.body)).toEqual([
        { devices: [{ device_id: 'a' }] },
        { devices: [{ device_id: 'a' }], zone_config: ZONE },
      ]);
    });

    it('starts listening for announcements on boot and stops on shutdown', async () => {
      const events = { start: vi.fn(), close: vi.fn().mockResolvedValue(undefined) };
      const publisher = new TelegrafManagerPublisherService(resolverReturning(), CONFIG, logger, '', {
        zoneConfig: { read: vi.fn().mockResolvedValue(null) },
        zoneConfigEvents: events,
      });

      publisher.onApplicationBootstrap();
      await publisher.onApplicationShutdown();

      expect(events.start).toHaveBeenCalledWith(expect.any(Function), expect.any(Function));
      expect(events.close).toHaveBeenCalled();
    });
  });

  describe('device change announcements', () => {
    it('has the resolver drop the announced devices, so the next tick reads them again instead of waiting for the refresh', async () => {
      const resolver = { ...resolverReturning([{ device_id: 'a' }]), invalidate: vi.fn() };
      let onDevicesChanged: (deviceIds: string[]) => void = () => undefined;
      const events = {
        start: vi.fn((_onChange: () => void, onDevices: (deviceIds: string[]) => void) => {
          onDevicesChanged = onDevices;
        }),
        close: vi.fn().mockResolvedValue(undefined),
      };
      const publisher = new TelegrafManagerPublisherService(resolver, CONFIG, logger, '', {
        zoneConfigEvents: events,
      });
      publisher.onApplicationBootstrap();

      onDevicesChanged(['a', 'b']);
      await publisher.onApplicationShutdown();

      expect(resolver.invalidate).toHaveBeenCalledWith(['a', 'b']);
    });
  });

  describe('device state relay', () => {
    const DEVICES = [{ device_id: 'a' }, { device_id: 'b' }];
    let tiers: Record<string, string>;
    const write = vi.fn();

    // states are relayed on snapshot ticks, so the cadence (ticks x push interval) is part of the ttl math
    function withStates(zone: unknown = null, snapshotEveryTicks = 1): TelegrafManagerPublisherService {
      fetchMock.mockImplementation(async (url: string) =>
        url.endsWith('/api/monitoring/device/states')
          ? { status: 200, json: async () => ({ devices: tiers }) }
          : { status: 204 },
      );
      const sets = Array.from({ length: 10 }, () => DEVICES);
      const zoneConfig = { read: vi.fn().mockResolvedValue(zone) };
      return new TelegrafManagerPublisherService(
        resolverReturning(...sets),
        { ...CONFIG, snapshotEveryTicks },
        logger,
        '',
        { zoneConfig, deviceStates: { write } },
      );
    }

    it('writes states with the zone TTL when the zone sets one', async () => {
      await withStates({ stateTtlSeconds: 1200 }).tick();
      expect(write.mock.calls.map((call) => call[2])).toEqual([1200, 1200]);
    });

    it('stretches a TTL that does not outlive its rewrite to two rewrites and warns, rather than letting states lapse', async () => {
      await withStates({ stateRefreshSeconds: 600 }).tick();
      expect(write.mock.calls.map((call) => call[2])).toEqual([900, 900]);

      write.mockClear();
      await withStates({ stateRefreshSeconds: 900 }).tick();
      expect(write.mock.calls.map((call) => call[2])).toEqual([1820, 1820]);
      expect(logger.warning).toHaveBeenCalledWith(expect.stringContaining('does not outlive'), expect.anything());
    });

    it('counts the snapshot cadence, so a ttl just above the refresh still outlives a late rewrite', async () => {
      // refresh 550s and ttl 600s pass validation, but with a 60s snapshot the rewrite can land at 610s
      await withStates({ stateRefreshSeconds: 550, stateTtlSeconds: 600 }, 6).tick();
      expect(write.mock.calls.map((call) => call[2])).toEqual([1220, 1220]);
    });

    beforeEach(() => {
      vi.useFakeTimers({ now: 1_000_000 });
      write.mockReset();
      write.mockResolvedValue(undefined);
      tiers = { a: 'full', b: 'suspended' };
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('writes every tracked device state after a snapshot, and not on delta ticks', async () => {
      const publisher = withStates();
      await publisher.tick();
      await publisher.tick();

      expect(write.mock.calls).toEqual([
        ['a', { tier: 'full', since: 1_000_000 }, 900, ''],
        ['b', { tier: 'suspended', since: 1_000_000 }, 900, ''],
      ]);
    });

    it('rewrites only changed tiers, then refreshes unchanged ones keeping when they entered the tier', async () => {
      const publisher = withStates();
      await publisher.tick();
      write.mockClear();

      vi.setSystemTime(1_060_000);
      tiers = { a: 'unauthorized', b: 'suspended' };
      publisher.onZoneConfigChanged();
      await publisher.tick();
      expect(write.mock.calls).toEqual([['a', { tier: 'unauthorized', since: 1_060_000 }, 900, '']]);
      write.mockClear();

      vi.setSystemTime(1_000_000 + 300_000);
      publisher.onZoneConfigChanged();
      await publisher.tick();
      expect(write.mock.calls).toEqual([['b', { tier: 'suspended', since: 1_000_000 }, 900, '']]);
    });

    it('logs a failed relay without failing the tick or forcing another snapshot', async () => {
      const publisher = withStates(null, 100);
      write.mockRejectedValue(new Error('redis down'));

      await expect(publisher.tick()).resolves.toBeUndefined();
      fetchMock.mockClear();
      await publisher.tick();

      expect(logger.warning).toHaveBeenCalledWith(expect.stringContaining('redis down'), expect.anything());
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
