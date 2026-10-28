import { describe, expect, it } from 'vitest';

import { CHASSIS_STATUS_MEASUREMENTS, KIND_CDU } from '@repo/monitoring-common';

import { bmcCredentials, type BmcCredentials } from '../../../common/bmc.types';
import { cduMeasurements } from '../../common/cdu-scrape-plan.service';
import { RecordedProbeClient } from '../../common/redfish-device-vendor-hints';
import {
  ALL_MEASUREMENTS,
  INFO_MEASUREMENTS,
  buildGroupedScrapePlan,
  buildScrapePlan,
  extractPoints,
} from '../../common/scrape-plan.service';
import { DeviceSensorsService } from '../device-sensors.service';
import type {
  ChassisStatusReader,
  DeviceVendorHints,
  RedfishProbeClient,
  ScrapePlanDeps,
  VendorHints,
} from '../device-sensors.types';
import { GpuLayout } from '../device-sensors.types';

const CREDS: BmcCredentials = bmcCredentials('172.16.32.40', 'USERID', 'secret');

const DEFAULT_HINTS: VendorHints = {
  baselineChassisId: '1',
  baselineUrlTrailingSlash: false,
  gpuLayout: GpuLayout.NONE,
  gpuCount: 0,
  gpuSlots: [],
  gpuChassisIds: [],
  gpuProcessorPaths: [],
  gpuTempSensorPaths: [],
  cpuProcessorPaths: [],
  drivePaths: [],
  nicPaths: [],
};

const toPlanHints = (h: VendorHints): Parameters<typeof buildScrapePlan>[0] => ({
  baselineChassisId: h.baselineChassisId,
  baselineUrlTrailingSlash: h.baselineUrlTrailingSlash,
  gpuLayout: h.gpuLayout as unknown as Parameters<typeof buildScrapePlan>[0]['gpuLayout'],
  gpuCount: h.gpuCount,
  gpuSlots: h.gpuSlots,
  gpuChassisIds: h.gpuChassisIds,
  gpuProcessorPaths: h.gpuProcessorPaths,
  gpuTempSensorPaths: h.gpuTempSensorPaths,
  cpuProcessorPaths: h.cpuProcessorPaths,
  drivePaths: h.drivePaths,
  nicPaths: h.nicPaths,
});

const SCRAPE_PLAN_DEPS: ScrapePlanDeps = {
  buildScrapePlan: (h) => buildScrapePlan(toPlanHints(h)),
  buildGroupedScrapePlan: (h) => buildGroupedScrapePlan(toPlanHints(h)),
  extractPoints: (body, probe) => extractPoints(body, probe) as never,
  allMeasurements: [...ALL_MEASUREMENTS, ...INFO_MEASUREMENTS],
};

class FixedHints implements DeviceVendorHints {
  constructor(private readonly hints: VendorHints) {}
  async get(): Promise<VendorHints> {
    return this.hints;
  }
}

class ExplodingProbe implements RedfishProbeClient {
  authRejected = false;
  constructor(
    private readonly okBody: Record<string, unknown>,
    private readonly failSubstr: string,
  ) {}
  resetAuth(): void {
    this.authRejected = false;
  }
  async get(_ip: string, path: string) {
    if (path.includes(this.failSubstr)) {
      throw new Error('boom');
    }
    return this.okBody;
  }
}

class HangingProbe implements RedfishProbeClient {
  authRejected = false;
  resetAuth(): void {
    this.authRejected = false;
  }
  async get(): Promise<Record<string, unknown> | null> {
    await new Promise<void>(() => {});
    return {};
  }
}

class ExplodingHints implements DeviceVendorHints {
  async get(): Promise<VendorHints> {
    throw new Error('vendor hints must not be queried');
  }
}

class CountingProbe implements RedfishProbeClient {
  authRejected = false;
  getCalls = 0;
  resetAuth(): void {
    this.authRejected = false;
  }
  async get(): Promise<Record<string, unknown> | null> {
    this.getCalls += 1;
    return {};
  }
}

describe('collect — server', () => {
  it('seeds all measurements even when probes return nothing', async () => {
    const svc = new DeviceSensorsService(new FixedHints(DEFAULT_HINTS), new RecordedProbeClient({}), SCRAPE_PLAN_DEPS);
    const doc = await svc.collect('42', CREDS);
    expect(Object.keys(doc).sort()).toEqual([...ALL_MEASUREMENTS, ...INFO_MEASUREMENTS].sort());
    for (const v of Object.values(doc)) expect(v).toEqual([]);
  });

  it('merges thermal and power readings', async () => {
    const probe = new RecordedProbeClient({
      '/redfish/v1/Chassis/1/Thermal': {
        Temperatures: [{ Name: 'Inlet', ReadingCelsius: 20 }],
        Fans: [{ Name: 'Fan 1', Reading: 3000 }],
      },
      '/redfish/v1/Chassis/1/Power': {
        PowerControl: [{ Name: 'Sys', PowerConsumedWatts: 410 }],
      },
    });
    const svc = new DeviceSensorsService(new FixedHints(DEFAULT_HINTS), probe, SCRAPE_PLAN_DEPS);
    const doc = await svc.collect('42', CREDS);
    expect(doc['bmc_inlet_temperature_celsius']).toEqual([{ sensor: 'Inlet', value: 20.0 }]);
    expect(doc['fan_speed_rpm']).toEqual([{ fan: '1', value: 3000.0 }]);
    expect(doc['chassis_power_watts']).toEqual([{ sensor: 'Sys', value: 410.0 }]);
  });

  it('merges per-gpu points into one array', async () => {
    const probe = new RecordedProbeClient({
      '/redfish/v1/Chassis/1/Sensors/90L0': { Reading: 40 },
      '/redfish/v1/Chassis/1/Sensors/91L0': { Reading: 42 },
      '/redfish/v1/Chassis/1/Sensors/GPU1_Power': { Reading: 300 },
      '/redfish/v1/Chassis/1/Sensors/GPU2_Power': { Reading: 310 },
    });
    const hints: VendorHints = {
      ...DEFAULT_HINTS,
      gpuLayout: GpuLayout.LENOVO_XCC,
      gpuCount: 2,
      gpuTempSensorPaths: ['/redfish/v1/Chassis/1/Sensors/90L0', '/redfish/v1/Chassis/1/Sensors/91L0'],
    };
    const svc = new DeviceSensorsService(new FixedHints(hints), probe, SCRAPE_PLAN_DEPS);
    const doc = await svc.collect('42', CREDS);
    const temps = [...(doc['gpu_temperature_celsius'] ?? [])].sort((a, b) =>
      String(a['gpu']).localeCompare(String(b['gpu'])),
    );
    expect(temps).toEqual([
      { gpu: '0', value: 40.0 },
      { gpu: '1', value: 42.0 },
    ]);
    expect(doc['gpu_power_watts'].length).toBe(2);
  });

  it('chassis_power_watts psu_sum fallback', async () => {
    const probe = new RecordedProbeClient({
      '/redfish/v1/Chassis/1/Power': {
        PowerControl: [],
        PowerSupplies: [
          { Name: 'PSU1', LastPowerOutputWatts: 300 },
          { Name: 'PSU2', LastPowerOutputWatts: 310 },
        ],
      },
    });
    const svc = new DeviceSensorsService(new FixedHints(DEFAULT_HINTS), probe, SCRAPE_PLAN_DEPS);
    const doc = await svc.collect('42', CREDS);
    expect(doc['chassis_power_watts']).toEqual([{ sensor: 'psu_sum', value: 610.0 }]);
    expect(doc['sensor_psu_watts'].length).toBe(2);
  });

  it('direct chassis power wins over psu_sum', async () => {
    const probe = new RecordedProbeClient({
      '/redfish/v1/Chassis/1/Power': {
        PowerControl: [{ Name: 'System', PowerConsumedWatts: 410 }],
        PowerSupplies: [{ Name: 'PSU1', LastPowerOutputWatts: 300 }],
      },
    });
    const svc = new DeviceSensorsService(new FixedHints(DEFAULT_HINTS), probe, SCRAPE_PLAN_DEPS);
    const doc = await svc.collect('42', CREDS);
    expect(doc['chassis_power_watts']).toEqual([{ sensor: 'System', value: 410.0 }]);
  });

  it('auth rejection surfaces flag and yields empty doc', async () => {
    const probe = new RecordedProbeClient({}, { rejectAuthForPassword: 'stale' });
    const svc = new DeviceSensorsService(new FixedHints(DEFAULT_HINTS), probe, SCRAPE_PLAN_DEPS);
    const doc = await svc.collect('42', bmcCredentials('10.0.0.1', 'u', 'stale'));
    expect(svc.authRejected).toBe(true);
    for (const v of Object.values(doc)) expect(v).toEqual([]);
  });

  it('auth flag is reset each collect', async () => {
    const probe = new RecordedProbeClient({
      '/redfish/v1/Chassis/1/Power': {
        PowerControl: [{ Name: 'Sys', PowerConsumedWatts: 100 }],
      },
    });
    probe.authRejected = true;
    const svc = new DeviceSensorsService(new FixedHints(DEFAULT_HINTS), probe, SCRAPE_PLAN_DEPS);
    await svc.collect('42', CREDS);
    expect(svc.authRejected).toBe(false);
  });

  it('failing probe yields partial results', async () => {
    const probe = new ExplodingProbe({ Temperatures: [{ Name: 'Inlet', ReadingCelsius: 20 }] }, '/Power');
    const svc = new DeviceSensorsService(new FixedHints(DEFAULT_HINTS), probe, SCRAPE_PLAN_DEPS);
    const doc = await svc.collect('42', CREDS);
    expect(doc['bmc_inlet_temperature_celsius']).toEqual([{ sensor: 'Inlet', value: 20.0 }]);
    expect(doc['sensor_voltage_volts']).toEqual([]);
  });

  it('skips all probing when local simulation is enabled, returning a shape-preserving empty doc', async () => {
    const prev = process.env.LOCAL_SIMULATION_ENABLED;
    process.env.LOCAL_SIMULATION_ENABLED = 'true';
    try {
      const probe = new CountingProbe();
      const svc = new DeviceSensorsService(new ExplodingHints(), probe, SCRAPE_PLAN_DEPS);
      const doc = await svc.collect('42', CREDS);
      expect(probe.getCalls).toBe(0);
      expect(Object.keys(doc).sort()).toEqual([...ALL_MEASUREMENTS, ...INFO_MEASUREMENTS].sort());
      for (const v of Object.values(doc)) expect(v).toEqual([]);
    } finally {
      if (prev === undefined) delete process.env.LOCAL_SIMULATION_ENABLED;
      else process.env.LOCAL_SIMULATION_ENABLED = prev;
    }
  });

  it('hanging probe times out to empty doc', async () => {
    const svc = new DeviceSensorsService(new FixedHints(DEFAULT_HINTS), new HangingProbe(), SCRAPE_PLAN_DEPS, {
      probeTimeoutSeconds: 0.05,
    });
    const doc = await svc.collect('42', CREDS);
    expect(Object.keys(doc).sort()).toEqual([...ALL_MEASUREMENTS, ...INFO_MEASUREMENTS].sort());
    for (const v of Object.values(doc)) expect(v).toEqual([]);
  });
});

describe('collect — concurrency', () => {
  it('does not cross-contaminate authRejected across concurrent collects', async () => {
    const created: TogglingProbe[] = [];
    const factory = (): TogglingProbe => {
      const p = new TogglingProbe();
      created.push(p);
      return p;
    };
    const svc = new DeviceSensorsService(new FixedHints(DEFAULT_HINTS), factory, SCRAPE_PLAN_DEPS);

    const rejectingCreds = bmcCredentials('10.0.0.1', 'u', 'stale');
    const okCreds = bmcCredentials('10.0.0.2', 'u', 'good');

    const calls: Promise<void>[] = [];
    const rejectFlags: boolean[] = [];
    for (let i = 0; i < 10; i++) {
      const creds = i % 2 === 0 ? rejectingCreds : okCreds;
      calls.push(
        svc.collect(`dev-${i}`, creds).then(() => {
          rejectFlags.push(svc.authRejected);
        }),
      );
    }
    await Promise.all(calls);

    expect(created.length).toBe(10);
    const probeSet = new Set(created);
    expect(probeSet.size).toBe(10);
  });

  it('a fresh probe is built per collect even when invoked sequentially', async () => {
    const created: RedfishProbeClient[] = [];
    const factory = (): RedfishProbeClient => {
      const p = new RecordedProbeClient({});
      created.push(p);
      return p;
    };
    const svc = new DeviceSensorsService(new FixedHints(DEFAULT_HINTS), factory, SCRAPE_PLAN_DEPS);
    await svc.collect('a', CREDS);
    await svc.collect('b', CREDS);
    await svc.collect('c', CREDS);
    expect(created.length).toBe(3);
  });
});

class TogglingProbe implements RedfishProbeClient {
  authRejected = false;
  resetAuth(): void {
    this.authRejected = false;
  }
  async get(
    _ip: string,
    _path: string,
    opts: { username: string; password: string; jobId?: string; signal?: AbortSignal },
  ): Promise<Record<string, unknown> | null> {
    await new Promise((r) => setTimeout(r, 0));
    if (opts.password === 'stale') {
      this.authRejected = true;
      return null;
    }
    return {};
  }
}

describe('collect — CDU', () => {
  it('uses CDU plan without discovery and seeds CDU catalog', async () => {
    const probe = new RecordedProbeClient({
      '/redfish/v1/ThermalEquipment/CDUs/1/PrimaryCoolantConnectors/1': {
        SupplyTemperatureCelsius: { Reading: 32.5 },
        FlowLitersPerMinute: { Reading: 120.0 },
      },
      '/redfish/v1/ThermalEquipment/CDUs/1/LeakDetection/LeakDetectors?$expand=*($levels=1)': {
        Members: [
          { Id: '1', DetectorState: 'OK' },
          { Id: '2', DetectorState: 'CriticalFlow' },
        ],
      },
    });
    const svc = new DeviceSensorsService(new ExplodingHints(), probe, SCRAPE_PLAN_DEPS);
    const doc = await svc.collect('cdu-1', CREDS, KIND_CDU);
    expect(Object.keys(doc).sort()).toEqual(
      cduMeasurements()
        .map(([n]) => n)
        .sort(),
    );
    expect('bmc_inlet_temperature_celsius' in doc).toBe(false);
    expect(doc['cdu_primary_supply_temp_celsius']).toEqual([{ value: 32.5 }]);
    const leaks = Object.fromEntries((doc['cdu_leak_detector_ok'] ?? []).map((p) => [p['detector'], p['value']]));
    expect(leaks).toEqual({ '1': 1.0, '2': 0.0 });
    expect(doc['cdu_pump_speed_percent']).toEqual([]);
  });
});

describe('chassis status collection', () => {
  const OUTPUT = ['Power Overload : true', 'Chassis Intrusion : inactive', 'Drive Fault : false'].join('\n');

  class StubReader implements ChassisStatusReader {
    calls: string[] = [];
    constructor(private readonly stdout: string | null) {}
    async read(deviceId: string): Promise<string | null> {
      this.calls.push(deviceId);
      return this.stdout;
    }
  }

  class ThrowingReader implements ChassisStatusReader {
    async read(): Promise<string | null> {
      throw new Error('RMCP+ session timeout');
    }
  }

  const service = (reader?: ChassisStatusReader): DeviceSensorsService =>
    new DeviceSensorsService(
      new FixedHints(DEFAULT_HINTS),
      () => new RecordedProbeClient({}),
      SCRAPE_PLAN_DEPS,
      reader === undefined ? {} : { chassisStatus: reader },
    );

  it('merges the flags into the same document the redfish probes fill', async () => {
    const doc = await service(new StubReader(OUTPUT)).collect('dev-1', CREDS);
    expect(doc.power_overload).toEqual([{ value: 1 }]);
    expect(doc.chassis_intrusion).toEqual([{ value: 0 }]);
    expect(doc.drive_fault).toEqual([{ value: 0 }]);
  });

  it('seeds every flag key even when no reader is wired, so json_v2 paths resolve', async () => {
    const doc = await service().collect('dev-1', CREDS);
    for (const name of CHASSIS_STATUS_MEASUREMENTS) {
      expect(doc[name]).toEqual([]);
    }
  });

  it('keeps the rest of the document when the ipmi call throws', async () => {
    const doc = await service(new ThrowingReader()).collect('dev-1', CREDS);
    expect(doc.power_overload).toEqual([]);
    expect(doc.bmc_inlet_temperature_celsius).toEqual([]);
  });

  it('leaves the flags empty when the command failed', async () => {
    const doc = await service(new StubReader(null)).collect('dev-1', CREDS);
    expect(doc.drive_fault).toEqual([]);
  });

  it('passes the device id through so the ipmi call is attributed to the same job', async () => {
    const reader = new StubReader(OUTPUT);
    await service(reader).collect('dev-42', CREDS);
    expect(reader.calls).toEqual(['dev-42']);
  });

  it('does not run an ipmi call for a cdu, which has no chassis fields', async () => {
    const reader = new StubReader(OUTPUT);
    await service(reader).collect('cdu-1', CREDS, KIND_CDU);
    expect(reader.calls).toEqual([]);
  });
});

describe('collect — focused groups', () => {
  const RICH_HINTS: VendorHints = {
    baselineChassisId: '1',
    baselineUrlTrailingSlash: false,
    gpuLayout: GpuLayout.NONE,
    gpuCount: 2,
    gpuSlots: [],
    gpuChassisIds: [],
    gpuProcessorPaths: ['/redfish/v1/Systems/1/Processors/GPU1', '/redfish/v1/Systems/1/Processors/GPU2'],
    gpuTempSensorPaths: [],
    cpuProcessorPaths: ['/redfish/v1/Systems/1/Processors/CPU1'],
    drivePaths: ['/redfish/v1/Systems/1/Storage/C/Drives/D1'],
    nicPaths: ['/redfish/v1/Systems/1/EthernetInterfaces/N1'],
  };

  class PathRecordingProbe implements RedfishProbeClient {
    authRejected = false;
    paths: string[] = [];
    resetAuth(): void {
      this.authRejected = false;
    }
    async get(_ip: string, path: string): Promise<Record<string, unknown> | null> {
      this.paths.push(path);
      return {};
    }
  }

  class RecordingChassis implements ChassisStatusReader {
    calls: string[] = [];
    constructor(private readonly stdout: string) {}
    async read(deviceId: string): Promise<string | null> {
      this.calls.push(deviceId);
      return this.stdout;
    }
  }

  const grouped = buildGroupedScrapePlan(toPlanHints(RICH_HINTS));
  const urls = (probes: { url: string }[]): string[] => probes.map((p) => p.url).sort();

  it('sensors group scrapes exactly the live-telemetry probes', async () => {
    const probe = new PathRecordingProbe();
    await new DeviceSensorsService(new FixedHints(RICH_HINTS), probe, SCRAPE_PLAN_DEPS).collect(
      '42',
      CREDS,
      'server',
      'sensors',
    );
    expect(probe.paths.sort()).toEqual(urls(grouped.sensors));
    expect(probe.paths).not.toContain(RICH_HINTS.drivePaths[0]);
  });

  it('health group scrapes only drive and nic probes', async () => {
    const probe = new PathRecordingProbe();
    await new DeviceSensorsService(new FixedHints(RICH_HINTS), probe, SCRAPE_PLAN_DEPS).collect(
      '42',
      CREDS,
      'server',
      'health',
    );
    expect(probe.paths.sort()).toEqual(urls(grouped.health));
    expect(probe.paths).not.toContain('/redfish/v1/Chassis/1/Thermal');
  });

  it('inventory group scrapes only identity probes', async () => {
    const probe = new PathRecordingProbe();
    await new DeviceSensorsService(new FixedHints(RICH_HINTS), probe, SCRAPE_PLAN_DEPS).collect(
      '42',
      CREDS,
      'server',
      'inventory',
    );
    expect(probe.paths.sort()).toEqual(urls(grouped.inventory));
  });

  it('all group scrapes every tier', async () => {
    const probe = new PathRecordingProbe();
    await new DeviceSensorsService(new FixedHints(RICH_HINTS), probe, SCRAPE_PLAN_DEPS).collect(
      '42',
      CREDS,
      'server',
      'all',
    );
    expect(probe.paths.sort()).toEqual(urls([...grouped.sensors, ...grouped.health, ...grouped.inventory]));
  });

  it('chassis_status group runs only the ipmi reader, no redfish probes', async () => {
    const probe = new PathRecordingProbe();
    const reader = new RecordingChassis('Power Overload : true');
    const svc = new DeviceSensorsService(new FixedHints(RICH_HINTS), () => probe, SCRAPE_PLAN_DEPS, {
      chassisStatus: reader,
    });
    const doc = await svc.collect('42', CREDS, 'server', 'chassis_status');
    expect(probe.paths).toEqual([]);
    expect(reader.calls).toEqual(['42']);
    expect(doc.power_overload).toEqual([{ value: 1 }]);
  });
});
