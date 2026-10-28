import { describe, expect, it, vi } from 'vitest';

import { CHASSIS_STATUS_MEASUREMENTS, KIND_CDU, KIND_SERVER } from '@repo/monitoring-common';

import { EmptyDeviceVendorHints } from '../../common/device-vendor-hints';
import { DeviceSensorsService } from '../device-sensors.service';
import type {
  ChassisStatusReader,
  MeasurementPoints,
  RedfishProbeClient,
  ScrapeGroup,
  ScrapePlanDeps,
  SensorProbe,
} from '../device-sensors.types';

function probeSpec(url: string): SensorProbe {
  return { url, extracts: [], tags: {} };
}

function makeScrapePlan(opts: {
  probes?: SensorProbe[];
  grouped?: Partial<Record<ScrapeGroup, SensorProbe[]>>;
  allMeasurements?: string[];
  pointsByUrl?: Record<string, MeasurementPoints>;
}): ScrapePlanDeps {
  return {
    allMeasurements: opts.allMeasurements ?? [],
    buildScrapePlan: () => opts.probes ?? [],
    buildGroupedScrapePlan: () => ({ sensors: [], health: [], inventory: [], ...opts.grouped }),
    extractPoints: (_body, probe) => opts.pointsByUrl?.[probe.url] ?? {},
  };
}

function makeProbe(get?: RedfishProbeClient['get']): RedfishProbeClient {
  return {
    authRejected: false,
    resetAuth: vi.fn(),
    get: get ?? vi.fn(async () => ({})),
  };
}

const hints = new EmptyDeviceVendorHints();

describe('DeviceSensorsService', () => {
  it('merges points from every probe into the measurement document', async () => {
    const svc = new DeviceSensorsService(
      hints,
      makeProbe(),
      makeScrapePlan({
        probes: [probeSpec('/a'), probeSpec('/b')],
        allMeasurements: ['temp', 'watts'],
        pointsByUrl: {
          '/a': { temp: [{ sensor: 'cpu', value: 40 }] },
          '/b': { watts: [{ sensor: 'psu', value: 100 }] },
        },
      }),
    );

    const { points } = await svc.collect('dev1', KIND_SERVER, 'all');

    expect(points.temp).toEqual([{ sensor: 'cpu', value: 40 }]);
    expect(points.watts).toEqual([{ sensor: 'psu', value: 100 }]);
  });

  it('keeps a healthy probe when a sibling probe throws', async () => {
    const svc = new DeviceSensorsService(
      hints,
      makeProbe(
        vi.fn(async (_bmcIp, path) => {
          if (path === '/bad') throw new Error('boom');
          return {};
        }),
      ),
      makeScrapePlan({
        probes: [probeSpec('/good'), probeSpec('/bad')],
        allMeasurements: ['temp'],
        pointsByUrl: { '/good': { temp: [{ sensor: 'cpu', value: 40 }] } },
      }),
    );

    const { points } = await svc.collect('dev1', KIND_SERVER, 'all');

    expect(points.temp).toEqual([{ sensor: 'cpu', value: 40 }]);
  });

  it('derives chassis_power_watts from the PSU readings when the chassis total is missing', async () => {
    const svc = new DeviceSensorsService(
      hints,
      makeProbe(),
      makeScrapePlan({
        probes: [probeSpec('/psu')],
        allMeasurements: ['sensor_psu_watts', 'chassis_power_watts'],
        pointsByUrl: {
          '/psu': {
            sensor_psu_watts: [
              { sensor: 'PS1', value: 60 },
              { sensor: 'PS2', value: 40 },
            ],
          },
        },
      }),
    );

    const { points } = await svc.collect('dev1', KIND_SERVER, 'all');

    expect(points.chassis_power_watts).toEqual([{ sensor: 'psu_sum', value: 100 }]);
  });

  it('resets auth before collecting and surfaces the probe auth-rejection afterward', async () => {
    const probe: RedfishProbeClient = {
      authRejected: false,
      resetAuth: vi.fn(),
      get: vi.fn(async () => {
        probe.authRejected = true;
        return {};
      }),
    };
    const svc = new DeviceSensorsService(hints, probe, makeScrapePlan({ probes: [probeSpec('/x')] }));

    const { authRejected } = await svc.collect('dev1', KIND_SERVER, 'all');

    expect(probe.resetAuth).toHaveBeenCalled();
    expect(authRejected).toBe(true);
  });

  it('routes the chassis_status group through the IPMI reader and skips Redfish probes', async () => {
    const reader: ChassisStatusReader = { read: vi.fn(async () => null) };
    const probe = makeProbe();
    const svc = new DeviceSensorsService(hints, probe, makeScrapePlan({}), { chassisStatus: reader });

    const { points: doc } = await svc.collect('dev1', KIND_SERVER, 'chassis_status');

    expect(reader.read).toHaveBeenCalledWith('dev1');
    expect(probe.get).not.toHaveBeenCalled();
    expect(Object.keys(doc).sort()).toEqual([...CHASSIS_STATUS_MEASUREMENTS].sort());
  });

  it('collects nothing for a CDU when the group excludes sensors', async () => {
    const probe = makeProbe();
    const svc = new DeviceSensorsService(hints, probe, makeScrapePlan({}));

    const { points: doc } = await svc.collect('cdu1', KIND_CDU, 'health');

    expect(probe.get).not.toHaveBeenCalled();
    expect(doc).toEqual({});
  });

  it('drops a probe that exceeds the timeout without failing the collection', async () => {
    const svc = new DeviceSensorsService(
      hints,
      makeProbe(vi.fn(() => new Promise<Record<string, unknown> | null>(() => {}))),
      makeScrapePlan({ probes: [probeSpec('/slow')], allMeasurements: ['temp'] }),
      { probeTimeoutSeconds: 0.01 },
    );

    const { points } = await svc.collect('dev1', KIND_SERVER, 'all');

    expect(points.temp).toEqual([]);
  });
});

describe('DeviceSensorsService tier enforcement', () => {
  for (const tier of ['unauthorized', 'suspended'] as const) {
    it(`skips the BMC probes and reports auth-rejection when ${tier}`, async () => {
      const probe = makeProbe();
      const svc = new DeviceSensorsService(hints, probe, makeScrapePlan({ probes: [probeSpec('/x')] }), {
        tierOf: () => tier,
      });

      const { points, authRejected } = await svc.collect('dev1', KIND_SERVER, 'sensors');

      expect(probe.get).not.toHaveBeenCalled();
      expect(points).toEqual({});
      expect(authRejected).toBe(true);
    });
  }

  it('throttles a degraded device to one collect per 3x the group interval', async () => {
    let now = 0;
    const probe = makeProbe();
    const svc = new DeviceSensorsService(hints, probe, makeScrapePlan({ grouped: { sensors: [probeSpec('/x')] } }), {
      tierOf: () => 'degraded',
      groupIntervalSeconds: { sensors: 300 },
      now: () => now,
    });

    await svc.collect('dev1', KIND_SERVER, 'sensors');
    expect(probe.get).toHaveBeenCalledTimes(1);

    now = 899;
    await svc.collect('dev1', KIND_SERVER, 'sensors');
    expect(probe.get).toHaveBeenCalledTimes(1);

    now = 900;
    await svc.collect('dev1', KIND_SERVER, 'sensors');
    expect(probe.get).toHaveBeenCalledTimes(2);
  });

  it('throttles each group independently', async () => {
    const now = 0;
    const probe = makeProbe();
    const svc = new DeviceSensorsService(
      hints,
      probe,
      makeScrapePlan({ grouped: { sensors: [probeSpec('/x')], health: [probeSpec('/y')] } }),
      { tierOf: () => 'degraded', groupIntervalSeconds: { sensors: 300, health: 600 }, now: () => now },
    );

    await svc.collect('dev1', KIND_SERVER, 'sensors');
    await svc.collect('dev1', KIND_SERVER, 'health');
    expect(probe.get).toHaveBeenCalledTimes(2);
  });
});
