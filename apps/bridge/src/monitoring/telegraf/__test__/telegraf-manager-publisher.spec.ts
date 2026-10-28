import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TelegrafManagerPublisherConfig } from '../../monitoring.config';
import type { OwnedDevice } from '../owned-device.types';
import type { OwnedDevicesProvider } from '../telegraf-manager-publisher.service';
import { TelegrafManagerPublisherService } from '../telegraf-manager-publisher.service';

const CONFIG: TelegrafManagerPublisherConfig = {
  managerUrl: 'http://mgr:18090',
  pushIntervalSeconds: 10,
  snapshotEveryTicks: 100,
  timeoutMs: 5000,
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
  it('does not push an empty set before the bridge has warmed', async () => {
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
});
