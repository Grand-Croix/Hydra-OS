import { describe, expect, it } from 'vitest';

import {
  ALL_MEASUREMENTS,
  DEFAULT_VENDOR_HINTS,
  GpuLayout,
  INFO_MEASUREMENTS,
  REDFISH_HEALTH_MAP,
  REDFISH_STATE_MAP,
  buildGroupedScrapePlan,
  buildScrapePlan,
  extractPoints,
  type SensorProbe,
  type VendorHints,
} from '../scrape-plan.service';

function hints(partial: Partial<VendorHints> = {}): VendorHints {
  return { ...DEFAULT_VENDOR_HINTS, ...partial };
}

function urls(plan: SensorProbe[]): string[] {
  return plan.map((p) => p.url);
}

describe('baseline scrape plan', () => {
  it('default hints emit only thermal and power', () => {
    expect(urls(buildScrapePlan(hints()))).toEqual(['/redfish/v1/Chassis/1/Thermal', '/redfish/v1/Chassis/1/Power']);
  });

  it('chassis id and trailing slash apply to both baseline urls', () => {
    const plan = buildScrapePlan(hints({ baselineChassisId: 'System.Embedded.1', baselineUrlTrailingSlash: true }));
    expect(plan[0].url).toBe('/redfish/v1/Chassis/System.Embedded.1/Thermal/');
    expect(plan[1].url).toBe('/redfish/v1/Chassis/System.Embedded.1/Power/');
  });

  it('thermal and power extract measurements are as documented', () => {
    const plan = buildScrapePlan(hints());
    const thermal = new Set(plan[0].extracts.map((e) => e.measurement));
    const power = new Set(plan[1].extracts.map((e) => e.measurement));
    expect(thermal).toEqual(
      new Set([
        'bmc_inlet_temperature_celsius',
        'bmc_exhaust_temperature_celsius',
        'cpu_temperature_celsius',
        'fan_speed_rpm',
        'sensor_fan_percent',
      ]),
    );
    expect(power).toEqual(
      new Set([
        'sensor_voltage_volts',
        'sensor_psu_watts',
        'chassis_power_watts',
        'psu_total_power_consumed_watts',
        'psu_total_power_capacity_watts',
        'psu_capacity_watts',
        'psu_input_watts',
        'psu_output_watts',
        'psu_input_voltage_volts',
        'psu_health_ok',
        'psu_health_status',
        'psu_model',
      ]),
    );
  });

  it('fan and psu carry firmware variant candidates', () => {
    const plan = buildScrapePlan(hints());
    const thermalPaths = new Set(plan[0].extracts.map((e) => `${e.measurement}|${e.valuePath}|${e.nameKey}`));
    expect(thermalPaths.has('fan_speed_rpm|Reading|Name')).toBe(true);
    expect(thermalPaths.has('sensor_fan_percent|CurrentReading|FanName')).toBe(true);
    const psuPaths = plan[1].extracts.filter((e) => e.measurement === 'sensor_psu_watts').map((e) => e.valuePath);
    expect(psuPaths).toContain('PowerOutputWatts');
    expect(psuPaths).toContain('LastPowerOutputWatts');
  });
});

describe('thermal sensor routing', () => {
  const thermal = () => buildScrapePlan(hints())[0];
  const route = (names: string[]) => {
    const out = extractPoints({ Temperatures: names.map((Name) => ({ Name, ReadingCelsius: 20 })) }, thermal());
    const seen: Record<string, string[]> = {};
    for (const [measurement, points] of Object.entries(out)) {
      seen[measurement] = points.map((p) => String(p['sensor'] ?? p['cpu'] ?? ''));
    }
    return seen;
  };

  it('collapses every live inlet spelling onto one metric, keeping the raw name in sensor', () => {
    expect(route(['01-Inlet Ambient', 'INLET_AIR_FIB', 'Inlet Temp', 'Inlet_Temp', 'Ambient Temp'])).toEqual({
      bmc_inlet_temperature_celsius: ['01-Inlet Ambient', 'INLET_AIR_FIB', 'Inlet Temp', 'Inlet_Temp', 'Ambient Temp'],
    });
  });

  it('does not read a component inlet as the chassis inlet', () => {
    expect(
      route(['11-PS 1 Inlet', 'PSU0_Inlet_Temp', 'HGX Inlet Temp', 'GPU Inlet Temp', 'SWB_Inlet_Temp', 'DOM_Inlet_T']),
    ).toEqual({});
  });

  it('reads the Dell chassis zones, which are prefixed rather than anchored', () => {
    expect(route(['System Board Inlet Temp', 'System Board Exhaust Temp'])).toEqual({
      bmc_inlet_temperature_celsius: ['System Board Inlet Temp'],
      bmc_exhaust_temperature_celsius: ['System Board Exhaust Temp'],
    });
  });

  it('does not publish a battery outlet as chassis exhaust', () => {
    expect(route(['Battery_outlet_T'])).toEqual({});
  });

  it('never reports a DIMM or VRM sensor as cpu die temperature', () => {
    expect(route(['CPU0_DIMM_Temp', 'CPU1_PMEM_DIMM_T', 'CPU1_VRMIN Temp', 'CPU_Tjmax'])).toEqual({});
  });

  it('reads a cpu temperature that leads with the unit word', () => {
    expect(route(['TEMP CPU1', 'TEMP_CPU2'])).toEqual({ cpu_temperature_celsius: ['1', '2'] });
  });

  it('routes exhaust, including the Connected prefix', () => {
    expect(route(['Exhaust Temp', 'Connected Exhaust Temp'])).toEqual({
      bmc_exhaust_temperature_celsius: ['Exhaust Temp', 'Connected Exhaust Temp'],
    });
  });

  it('tags cpu temperature with the socket ordinal, not the vendor prefix', () => {
    expect(route(['CPU 1 Temp', 'CPU2 Temp', '02-CPU 3'])).toEqual({
      cpu_temperature_celsius: ['1', '2', '3'],
    });
  });

  it('collapses two spellings of the same socket rather than emitting the series twice', () => {
    expect(route(['CPU 1 Temp', '02-CPU 1'])).toEqual({ cpu_temperature_celsius: ['1'] });
  });

  it('drops a temperature matching no zone, as the exporter does on this path', () => {
    expect(route(['04-P1 DIMM 1-6', 'PCH Temp', 'System Temp'])).toEqual({});
  });

  it('tags fan speed with the vendor token and strips a Tach suffix', () => {
    const out = extractPoints(
      {
        Fans: [
          { Name: 'Fan 1', Reading: 3000 },
          { Name: 'Fan 1A Tach', Reading: 4000 },
        ],
      },
      thermal(),
    );
    expect(out['fan_speed_rpm']).toEqual([
      { fan: '1', value: 3000 },
      { fan: '1A', value: 4000 },
    ]);
  });

  it('keeps the whole name for fans that do not start with fan', () => {
    const out = extractPoints(
      {
        Fans: [
          { Name: 'LOWER FAN1 F', Reading: 6779 },
          { Name: 'UPPER FAN5 R', Reading: 6383 },
        ],
      },
      thermal(),
    );
    expect(out['fan_speed_rpm']).toEqual([
      { fan: 'LOWER FAN1 F', value: 6779 },
      { fan: 'UPPER FAN5 R', value: 6383 },
    ]);
  });

  it('drops telegraf’s invented names, which the exporter catalog has no entry for', () => {
    expect(ALL_MEASUREMENTS).not.toContain('sensor_temperature_celsius');
    expect(ALL_MEASUREMENTS).not.toContain('sensor_fan_rpm');
  });
});

describe('vendor layouts', () => {
  it('Cisco emits five probes per gpu with zero-based gpu, skipping the absent DRAM power sensor', () => {
    const plan = buildScrapePlan(hints({ gpuLayout: GpuLayout.CISCO_CBMC, gpuCount: 2 }));
    const gpu = plan.filter((p) => p.url.includes('/Chassis/GPU_'));
    expect(gpu.length).toBe(10);
    const first = gpu.filter((p) => p.url.includes('GPU_1/'));
    expect(first.every((p) => p.tags['gpu'] === '0')).toBe(true);
    expect(urls(first)).toEqual([
      '/redfish/v1/Chassis/GPU_1/Sensors/temperature_GPU_1_Temp_0',
      '/redfish/v1/Chassis/GPU_1/Sensors/temperature_GPU_1_DRAM_0_Temp_0',
      '/redfish/v1/Chassis/GPU_1/Sensors/power_GPU_1_Power_0',
      '/redfish/v1/Chassis/GPU_1/Sensors/voltage_GPU_1_Voltage_0',
      '/redfish/v1/Chassis/GPU_1/Sensors/energy_GPU_1_Energy_0',
    ]);
    expect(plan.some((p) => p.url.endsWith('_DRAM_0_Power_0'))).toBe(false);
  });

  it('Cisco reads psu and system watts from the expanded sensors collection', () => {
    const plan = buildScrapePlan(hints({ gpuLayout: GpuLayout.CISCO_CBMC, gpuCount: 1, baselineChassisId: 'chassis' }));
    const sensors = plan.find((p) => p.url === '/redfish/v1/Chassis/chassis/Sensors?$expand=.($levels=1)');
    expect(sensors).toBeDefined();
    const out = extractPoints(
      {
        Members: [
          { Name: 'POWER SYSTEM', Reading: 837 },
          { Name: 'POWER PSU1', Reading: 200 },
          { Name: 'POWER PSU2', Reading: 213 },
          { Name: 'POWER CPU1', Reading: 119 },
        ],
      },
      sensors as SensorProbe,
    );
    expect(out['chassis_power_watts']).toEqual([{ sensor: 'POWER SYSTEM', value: 837 }]);
    expect(out['sensor_psu_watts']).toEqual([
      { sensor: 'POWER PSU1', value: 200 },
      { sensor: 'POWER PSU2', value: 213 },
    ]);
    expect(out['psu_output_watts']).toEqual([
      { psu: '1', value: 200 },
      { psu: '2', value: 213 },
    ]);
  });

  it('NVIDIA HGX emits six probes per chassis id', () => {
    const plan = buildScrapePlan(hints({ gpuLayout: GpuLayout.NVIDIA_HGX, gpuChassisIds: ['HGX_GPU_0', 'HGX_GPU_1'] }));
    const gpu = plan.filter((p) => p.url.includes('/Sensors/HGX_GPU_'));
    expect(gpu.length).toBe(12);
    const measurements = new Set(gpu.flatMap((p) => p.extracts.map((e) => e.measurement)));
    expect(measurements).toEqual(
      new Set([
        'gpu_temperature_celsius',
        'gpu_dram_temperature_celsius',
        'gpu_power_watts',
        'gpu_dram_power_watts',
        'gpu_voltage_volts',
        'gpu_energy_joules',
      ]),
    );
  });

  it('NVIDIA HGX voltage and energy read the sibling chassis sensors', () => {
    const plan = buildScrapePlan(hints({ gpuLayout: GpuLayout.NVIDIA_HGX, gpuChassisIds: ['HGX_GPU_SXM_1'] }));
    const byUrl = Object.fromEntries(plan.map((p) => [p.url, p]));
    const volt = byUrl['/redfish/v1/Chassis/HGX_GPU_SXM_1/Sensors/HGX_GPU_SXM_1_Voltage_0'];
    const energy = byUrl['/redfish/v1/Chassis/HGX_GPU_SXM_1/Sensors/HGX_GPU_SXM_1_Energy_0'];
    expect(extractPoints({ Reading: 0.795 }, volt).gpu_voltage_volts).toEqual([{ gpu: '0', value: 0.795 }]);
    expect(extractPoints({ Reading: null }, energy).gpu_energy_joules).toBeUndefined();
  });

  it('the exporter names the DRAM sensors dram, not memory — gpu_memory_* is the NVML family', () => {
    expect(ALL_MEASUREMENTS).toContain('gpu_dram_temperature_celsius');
    expect(ALL_MEASUREMENTS).toContain('gpu_dram_power_watts');
    expect(ALL_MEASUREMENTS).not.toContain('gpu_memory_temperature_celsius');
    expect(ALL_MEASUREMENTS).not.toContain('gpu_memory_power_watts');
  });

  it('NVIDIA HGX chassis id appears in both path segments', () => {
    const plan = buildScrapePlan(hints({ gpuLayout: GpuLayout.NVIDIA_HGX, gpuChassisIds: ['HGX_GPU_SXM_1'] }));
    expect(plan.some((p) => p.url === '/redfish/v1/Chassis/HGX_GPU_SXM_1/Sensors/HGX_GPU_SXM_1_TEMP_0')).toBe(true);
  });

  it('Supermicro ASPEED keyed by slot with positional gpu, no power probe', () => {
    const plan = buildScrapePlan(hints({ gpuLayout: GpuLayout.SUPERMICRO_ASPEED, gpuSlots: [2, 5] }));
    const gpu = plan.filter((p) => p.url.includes('/Sensors/GPU') && p.url.includes('Temp'));
    expect(urls(gpu)).toEqual(['/redfish/v1/Chassis/1/Sensors/GPU2Temp', '/redfish/v1/Chassis/1/Sensors/GPU5Temp']);
    expect(gpu[0].tags['gpu']).toBe('0');
    expect(gpu[1].tags['gpu']).toBe('1');
    expect(gpu.flatMap((p) => p.extracts.map((e) => e.measurement))).not.toContain('gpu_power_watts');
  });

  it('Dell iDRAC9: single array probe with two extracts and milliwatt scale', () => {
    const plan = buildScrapePlan(
      hints({
        baselineChassisId: 'System.Embedded.1',
        gpuLayout: GpuLayout.DELL_IDRAC9,
        gpuCount: 8,
      }),
    );
    const dell = plan.filter((p) => p.url.includes('DellGPUSensors'));
    expect(dell.length).toBe(1);
    const byMeasurement = Object.fromEntries(dell[0].extracts.map((e) => [e.measurement, e]));
    expect(byMeasurement['gpu_temperature_celsius'].array).toBe('Members');
    expect(byMeasurement['gpu_temperature_celsius'].nameTag).toBe('gpu');
    expect(byMeasurement['gpu_temperature_celsius'].rankNumericTag).toBe(true);
    expect(byMeasurement['gpu_power_watts'].scale).toBe(0.001);
  });

  it('Lenovo XCC: power per GPU, temp from discovered PCIe-slot sensors, no ProcessorMetrics', () => {
    const plan = buildScrapePlan(
      hints({
        gpuLayout: GpuLayout.LENOVO_XCC,
        gpuCount: 3,
        gpuProcessorPaths: [
          '/redfish/v1/Systems/1/Processors/GPU1',
          '/redfish/v1/Systems/1/Processors/GPU2',
          '/redfish/v1/Systems/1/Processors/GPU3',
        ],
        gpuTempSensorPaths: ['/redfish/v1/Chassis/1/Sensors/90L0', '', '/redfish/v1/Chassis/1/Sensors/92L0'],
      }),
    );
    expect(plan.some((p) => p.url.endsWith('/ProcessorMetrics'))).toBe(false);
    const power = plan.filter((p) => p.url.endsWith('_Power'));
    expect(power.map((p) => p.url)).toEqual([
      '/redfish/v1/Chassis/1/Sensors/GPU1_Power',
      '/redfish/v1/Chassis/1/Sensors/GPU2_Power',
      '/redfish/v1/Chassis/1/Sensors/GPU3_Power',
    ]);
    expect(plan.some((p) => p.url.endsWith('_Temp'))).toBe(false);
    const temp = plan.filter((p) => p.extracts.some((e) => e.measurement === 'gpu_temperature_celsius'));
    expect(temp.map((p) => [p.url, p.tags['gpu']])).toEqual([
      ['/redfish/v1/Chassis/1/Sensors/90L0', '0'],
      ['/redfish/v1/Chassis/1/Sensors/92L0', '2'],
    ]);
  });

  it('GraphicsController: one probe per GPU carries both layout candidates', () => {
    const plan = buildScrapePlan(hints({ gpuLayout: GpuLayout.GRAPHICS_CONTROLLER, gpuCount: 3 }));
    const gpu = plan.filter((p) => p.url.includes('GraphicsControllers'));
    expect(urls(gpu)).toEqual([
      '/redfish/v1/Systems/1/GraphicsControllers/GPU0',
      '/redfish/v1/Systems/1/GraphicsControllers/GPU1',
      '/redfish/v1/Systems/1/GraphicsControllers/GPU2',
    ]);
    expect(gpu.map((p) => p.tags['gpu'])).toEqual(['0', '1', '2']);
    const paths = new Set(gpu[0].extracts.map((e) => e.valuePath));
    expect(paths).toEqual(
      new Set([
        'Oem.Public.Temperature',
        'Oem.Temperature',
        'Oem.Public.PowerWatts',
        'PowerWatts',
        'Oem.Public.GPUUtilization',
        'Oem.Public.OperatingSpeedMHz',
        'Oem.Public.EccCorrectableErrorCount',
        'Oem.Public.EccUnCorrectableErrorCount',
        'Model',
        'Manufacturer',
        'SerialNumber',
        'Oem.Public.GPU_UUID',
        'Status.State',
        'Status.Health',
      ]),
    );
  });

  it('GraphicsController: enriched telemetry from an Aivres GPU body', () => {
    const plan = buildScrapePlan(hints({ gpuLayout: GpuLayout.GRAPHICS_CONTROLLER, gpuCount: 1 }));
    const gpu = plan.find((p) => p.url.includes('GraphicsControllers'))!;
    const out = extractPoints(
      {
        Manufacturer: 'NVIDIA',
        Model: 'B200 180GB HBM3e',
        SerialNumber: '1652225009397',
        Status: { Health: 'OK', State: 'Enabled' },
        Oem: {
          Public: {
            GPU_UUID: '1a10239c-b762-bb97-5a4e-3e4c89180f7d',
            Temperature: 37,
            PowerWatts: 200,
            GPUUtilization: '2',
            OperatingSpeedMHz: '1965',
            EccCorrectableErrorCount: '0',
            EccUnCorrectableErrorCount: '0',
          },
        },
      },
      gpu,
    );
    expect(out['gpu_temperature_celsius']).toEqual([{ gpu: '0', value: 37.0 }]);
    expect(out['gpu_power_watts']).toEqual([{ gpu: '0', value: 200.0 }]);
    expect(out['gpu_sm_utilization_percent']).toEqual([{ gpu: '0', value: 2.0 }]);
    expect(out['gpu_operating_speed_mhz']).toEqual([{ gpu: '0', value: 1965.0 }]);
    expect(out['gpu_ecc_correctable_errors_total']).toEqual([{ gpu: '0', value: 0.0 }]);
    expect(out['gpu_model']).toEqual([{ gpu: '0', value: 'B200 180GB HBM3e', info: 1 }]);
    expect(out['gpu_device']).toEqual([{ gpu: '0', value: '1a10239c-b762-bb97-5a4e-3e4c89180f7d', info: 1 }]);
    expect(out['gpu_state']).toEqual([{ gpu: '0', value: 1.0 }]);
    expect(out['gpu_health_ok']).toEqual([{ gpu: '0', value: 1.0 }]);
  });
});

describe('extractPoints', () => {
  const baseline = buildScrapePlan(hints());

  it('array extract drops nulls and non-dicts', () => {
    const body = {
      Temperatures: [{ Name: 'Inlet', ReadingCelsius: 21 }, { Name: 'CPU1', ReadingCelsius: null }, 'junk'],
      Fans: [],
    };
    const out = extractPoints(body, baseline[0]);
    expect(out['bmc_inlet_temperature_celsius']).toEqual([{ sensor: 'Inlet', value: 21.0 }]);
    expect(out['cpu_temperature_celsius']).toBeUndefined();
    expect(out['fan_speed_rpm']).toBeUndefined();
  });

  it('missing array key is skipped', () => {
    const out = extractPoints({ Temperatures: [{ Name: 'Ambient', ReadingCelsius: 1 }] }, baseline[0]);
    expect(Object.keys(out)).toEqual(['bmc_inlet_temperature_celsius']);
  });

  it('modern graphics-controller body yields one point per measurement', () => {
    const plan = buildScrapePlan(hints({ gpuLayout: GpuLayout.GRAPHICS_CONTROLLER, gpuCount: 1 }));
    const gpu = plan.find((p) => p.url.includes('GraphicsControllers'))!;
    const out = extractPoints({ Oem: { Public: { Temperature: 55, PowerWatts: 300 } } }, gpu);
    expect(out['gpu_temperature_celsius']).toEqual([{ gpu: '0', value: 55.0 }]);
    expect(out['gpu_power_watts']).toEqual([{ gpu: '0', value: 300.0 }]);
  });

  it('legacy graphics-controller body yields one point per measurement', () => {
    const plan = buildScrapePlan(hints({ gpuLayout: GpuLayout.GRAPHICS_CONTROLLER, gpuCount: 1 }));
    const gpu = plan.find((p) => p.url.includes('GraphicsControllers'))!;
    const out = extractPoints({ PowerWatts: '275.5', Oem: { Temperature: 50 } }, gpu);
    expect(out['gpu_temperature_celsius']).toEqual([{ gpu: '0', value: 50.0 }]);
    expect(out['gpu_power_watts']).toEqual([{ gpu: '0', value: 275.5 }]);
  });

  it('Dell milliwatt scale applied', () => {
    const plan = buildScrapePlan(
      hints({
        baselineChassisId: 'System.Embedded.1',
        gpuLayout: GpuLayout.DELL_IDRAC9,
        gpuCount: 1,
      }),
    );
    const dell = plan.find((p) => p.url.includes('DellGPUSensors'))!;
    const body = {
      Members: [{ DeviceID: 'Video.Slot.21-1', PrimaryGPUTemperatureCelsius: 45, PowerConsumptionmW: 48000 }],
    };
    const out = extractPoints(body, dell);
    expect(out['gpu_power_watts']).toEqual([{ gpu: '0', value: 48.0 }]);
  });

  it('Dell gpu ranked by physical slot', () => {
    const plan = buildScrapePlan(
      hints({
        baselineChassisId: 'System.Embedded.1',
        gpuLayout: GpuLayout.DELL_IDRAC9,
        gpuCount: 3,
      }),
    );
    const dell = plan.find((p) => p.url.includes('DellGPUSensors'))!;
    const body = {
      Members: [
        { DeviceID: 'Video.Slot.28-1', PrimaryGPUTemperatureCelsius: 50 },
        { DeviceID: 'Video.Slot.23-1', PrimaryGPUTemperatureCelsius: 51 },
        { DeviceID: 'Video.Slot.25-1', PrimaryGPUTemperatureCelsius: 52 },
      ],
    };
    const out = extractPoints(body, dell);
    const byIndex = Object.fromEntries((out['gpu_temperature_celsius'] ?? []).map((p) => [p['gpu'], p['value']]));
    expect(byIndex).toEqual({ '0': 51.0, '1': 52.0, '2': 50.0 });
  });

  it('iLO4 fan rpm and percent are mutually exclusive', () => {
    const body = {
      Fans: [
        { Name: 'Fan 1', Reading: 3000 },
        { FanName: 'Fan 2', CurrentReading: 19, Units: 'Percent' },
      ],
    };
    const out = extractPoints(body, baseline[0]);
    expect(out['fan_speed_rpm']).toEqual([{ fan: '1', value: 3000.0 }]);
    expect(out['sensor_fan_percent']).toEqual([{ sensor: 'Fan 2', value: 19.0 }]);
  });

  it('PSU LastPowerOutputWatts fallback', () => {
    const body = { PowerSupplies: [{ Name: 'PSU1', LastPowerOutputWatts: 60 }] };
    const out = extractPoints(body, baseline[1]);
    expect(out['sensor_psu_watts']).toEqual([{ sensor: 'PSU1', value: 60.0 }]);
  });

  it('boolean reading rejected', () => {
    const out = extractPoints({ Temperatures: [{ Name: 'X', ReadingCelsius: true }] }, baseline[0]);
    expect(out).toEqual({});
  });

  it('NaN and Inf readings dropped', () => {
    const body = {
      Temperatures: [
        { Name: 'Inlet A', ReadingCelsius: Number.NaN },
        { Name: 'Inlet B', ReadingCelsius: Number.POSITIVE_INFINITY },
        { Name: 'Inlet C', ReadingCelsius: 'NaN' },
        { Name: 'Inlet D', ReadingCelsius: 20 },
      ],
    };
    const out = extractPoints(body, baseline[0]);
    expect(out['bmc_inlet_temperature_celsius']).toEqual([{ sensor: 'Inlet D', value: 20.0 }]);
  });

  it('a routed extract drops an unnamed element, which it cannot classify', () => {
    const out = extractPoints({ Temperatures: [{ ReadingCelsius: 16 }] }, baseline[0]);
    expect(out['bmc_inlet_temperature_celsius']).toBeUndefined();
  });

  it('an unrouted extract still emits an untagged point', () => {
    const out = extractPoints({ PowerControl: [{ PowerConsumedWatts: 410 }] }, baseline[1]);
    expect(out['psu_total_power_consumed_watts']).toEqual([{ value: 410.0 }]);
  });
});

describe('measurement coverage across layouts', () => {
  const LAYOUTS: VendorHints[] = [
    hints({ gpuLayout: GpuLayout.CISCO_CBMC, gpuCount: 1 }),
    hints({ gpuLayout: GpuLayout.NVIDIA_HGX, gpuChassisIds: ['HGX_GPU_0'] }),
    hints({ gpuLayout: GpuLayout.SUPERMICRO_ASPEED, gpuSlots: [1] }),
    hints({
      baselineChassisId: 'System.Embedded.1',
      gpuLayout: GpuLayout.DELL_IDRAC9,
      gpuCount: 1,
    }),
    hints({ gpuLayout: GpuLayout.LENOVO_XCC, gpuCount: 1 }),
    hints({ gpuLayout: GpuLayout.GRAPHICS_CONTROLLER, gpuCount: 1 }),
  ];

  it('every emitted measurement is declared in ALL_MEASUREMENTS', () => {
    const emitted = new Set<string>();
    for (const h of LAYOUTS) {
      for (const p of buildScrapePlan(h)) {
        for (const e of p.extracts) emitted.add(e.measurement);
      }
    }
    const declared = new Set<string>([...ALL_MEASUREMENTS, ...INFO_MEASUREMENTS]);
    for (const m of emitted) expect(declared.has(m)).toBe(true);
    expect(emitted.has('gpu_temperature_celsius')).toBe(true);
    expect(emitted.has('gpu_dram_power_watts')).toBe(true);
  });
});

describe('info metrics', () => {
  const paths = [
    '/redfish/v1/Systems/System.Embedded.1/Processors/Video.Slot.23-1',
    '/redfish/v1/Systems/System.Embedded.1/Processors/Video.Slot.21-1',
  ];
  const hints = { ...DEFAULT_VENDOR_HINTS, gpuProcessorPaths: paths };
  const infoProbe = () =>
    buildScrapePlan(hints).find((p) => p.url.endsWith('Video.Slot.21-1') && !p.url.endsWith('ProcessorMetrics'));

  it('probes the processor resource, not its metrics child', () => {
    const urls = buildScrapePlan(hints).map((p) => p.url);
    expect(urls).toContain('/redfish/v1/Systems/System.Embedded.1/Processors/Video.Slot.21-1');
    expect(urls).toContain('/redfish/v1/Systems/System.Embedded.1/Processors/Video.Slot.21-1/ProcessorMetrics');
  });

  it('puts the payload in a value tag and sets info to 1', () => {
    const probe = infoProbe();
    expect(probe).toBeDefined();
    const points = extractPoints({ Model: 'NVIDIA H200', Manufacturer: 'NVIDIA Corporation' }, probe!);
    expect(points.gpu_model).toEqual([{ gpu: '0', value: 'NVIDIA H200', info: 1 }]);
    expect(points.gpu_manufacturer).toEqual([{ gpu: '0', value: 'NVIDIA Corporation', info: 1 }]);
  });

  it('sets info to 0 for an empty string rather than dropping the series', () => {
    expect(extractPoints({ Model: '' }, infoProbe()!).gpu_model).toEqual([{ gpu: '0', value: '', info: 0 }]);
  });

  it('omits a field the vendor does not populate', () => {
    const points = extractPoints({ Model: 'NVIDIA H200' }, infoProbe()!);
    expect(points.gpu_device).toBeUndefined();
    expect(points.gpu_serial).toBeUndefined();
  });

  it('ignores a non-string reading rather than coercing it', () => {
    expect(extractPoints({ Model: 1234 }, infoProbe()!).gpu_model).toBeUndefined();
  });

  it('names measurements without the _info suffix so the serializer rebuilds it', () => {
    for (const name of INFO_MEASUREMENTS) {
      expect(name.endsWith('_info')).toBe(false);
    }
  });

  it('shares the gpu index with the metrics probe for the same card', () => {
    const plan = buildScrapePlan(hints);
    const info = plan.find((p) => p.url.endsWith('Video.Slot.21-1'));
    const metrics = plan.find((p) => p.url.endsWith('Video.Slot.21-1/ProcessorMetrics'));
    expect(info?.tags.gpu).toBe(metrics?.tags.gpu);
  });
});

describe('drive and nic probes', () => {
  const hints = {
    ...DEFAULT_VENDOR_HINTS,
    drivePaths: ['/redfish/v1/Systems/1/Storage/C1/Drives/Drive.Bay_0'],
    nicPaths: ['/redfish/v1/Systems/1/EthernetInterfaces/NIC.1'],
  };
  const probeFor = (fragment: string) => buildScrapePlan(hints).find((p) => p.url.endsWith(fragment));

  it('tags drive points by member id', () => {
    const points = extractPoints({ CapacityBytes: 800000000000, Model: 'Micron_7450' }, probeFor('Drive.Bay_0')!);
    expect(points.drive_size_bytes).toEqual([{ drive: 'Drive.Bay_0', value: 800000000000 }]);
    expect(points.drive_model).toEqual([{ drive: 'Drive.Bay_0', value: 'Micron_7450', info: 1 }]);
  });

  it('reads health from the nested Status object', () => {
    const points = extractPoints({ Status: { Health: 'Critical', State: 'Enabled' } }, probeFor('Drive.Bay_0')!);
    expect(points.drive_health).toEqual([{ drive: 'Drive.Bay_0', value: 'Critical', info: 1 }]);
  });

  it('stringifies a boolean payload lowercase, carrying the predicate only in the value tag', () => {
    const yes = extractPoints({ FailurePredicted: true }, probeFor('Drive.Bay_0')!);
    const no = extractPoints({ FailurePredicted: false }, probeFor('Drive.Bay_0')!);
    expect(yes.drive_failure_predicted).toEqual([{ drive: 'Drive.Bay_0', value: 'true', info: 1 }]);
    expect(no.drive_failure_predicted).toEqual([{ drive: 'Drive.Bay_0', value: 'false', info: 1 }]);
  });

  it('tags nic points by member id and skips a null speed', () => {
    const points = extractPoints({ MACAddress: '08:3a:88:ff:ee:3e', SpeedMbps: null }, probeFor('NIC.1')!);
    expect(points.nic_mac_address).toEqual([{ nic: 'NIC.1', value: '08:3a:88:ff:ee:3e', info: 1 }]);
    expect(points.nic_speed_mbps).toBeUndefined();
  });

  it('reads a cisco NetworkPort shape and qualifies the tag with its adapter', () => {
    const ciscoHints = {
      ...DEFAULT_VENDOR_HINTS,
      nicPaths: [
        '/redfish/v1/Chassis/chassis/NetworkAdapters/OCP_NIC/NetworkPorts/NetworkPort_0',
        '/redfish/v1/Chassis/chassis/NetworkAdapters/FHHL_10/NetworkPorts/NetworkPort_0',
      ],
    };
    const probe = buildScrapePlan(ciscoHints).find((p) => p.url.includes('OCP_NIC'))!;
    const points = extractPoints(
      {
        CurrentLinkSpeedMbps: 0,
        LinkStatus: 'Down',
        AssociatedNetworkAddresses: ['30:3E:A7:39:41:AC'],
        Status: { Health: 'OK' },
      },
      probe,
    );
    expect(points.nic_speed_mbps).toEqual([{ nic: 'OCP_NIC_NetworkPort_0', value: 0 }]);
    expect(points.nic_link_status).toEqual([{ nic: 'OCP_NIC_NetworkPort_0', value: 'Down', info: 1 }]);
    expect(points.nic_mac_address).toEqual([{ nic: 'OCP_NIC_NetworkPort_0', value: '30:3E:A7:39:41:AC', info: 1 }]);
    expect(points.nic_health).toEqual([{ nic: 'OCP_NIC_NetworkPort_0', value: 'OK', info: 1 }]);
  });

  it('emits no drive or nic probes when discovery found none', () => {
    const urls = buildScrapePlan(DEFAULT_VENDOR_HINTS).map((p) => p.url);
    expect(urls.some((u) => u.includes('/Drives/'))).toBe(false);
    expect(urls.some((u) => u.includes('/EthernetInterfaces/'))).toBe(false);
  });

  it('omits the smart family, which is vendor-oem and not uniformly reachable', () => {
    const measurements = new Set(buildScrapePlan(hints).flatMap((p) => p.extracts.map((e) => e.measurement)));
    expect([...measurements].some((m) => m.startsWith('drive_smart_'))).toBe(false);
  });
});

describe('gpu ecc counters', () => {
  const hints = { ...DEFAULT_VENDOR_HINTS, gpuProcessorPaths: ['/redfish/v1/Systems/1/Processors/GPU_1'] };
  const probe = () => buildScrapePlan(hints).find((p) => p.url.endsWith('/ProcessorMetrics'))!;

  it('reads both counters from CacheMetricsTotal.LifeTime', () => {
    const body = {
      CacheMetricsTotal: { LifeTime: { CorrectableECCErrorCount: 7, UncorrectableECCErrorCount: 0 } },
    };
    const points = extractPoints(body, probe());
    expect(points.gpu_ecc_correctable_errors_total).toEqual([{ gpu: '0', value: 7 }]);
    expect(points.gpu_ecc_uncorrectable_errors_total).toEqual([{ gpu: '0', value: 0 }]);
  });

  it('emits a zero count rather than dropping it', () => {
    const body = { CacheMetricsTotal: { LifeTime: { CorrectableECCErrorCount: 0 } } };
    expect(extractPoints(body, probe()).gpu_ecc_correctable_errors_total).toEqual([{ gpu: '0', value: 0 }]);
  });

  it('emits nothing on firmware without CacheMetricsTotal', () => {
    const points = extractPoints({ BandwidthPercent: 0 }, probe());
    expect(points.gpu_ecc_correctable_errors_total).toBeUndefined();
    expect(points.gpu_ecc_uncorrectable_errors_total).toBeUndefined();
  });

  it('reads nvlink bandwidth from the gbps-named Oem.Nvidia fields, adding no request', () => {
    const body = {
      Oem: {
        Nvidia: { NVLinkRawRxBandwidthGbps: 12.5, NVLinkRawTxBandwidthGbps: 9, GraphicsEngineActivityPercent: 44 },
      },
    };
    const points = extractPoints(body, probe());
    expect(points.gpu_nvlink_rx_bandwidth_gbps).toEqual([{ gpu: '0', value: 12.5 }]);
    expect(points.gpu_nvlink_tx_bandwidth_gbps).toEqual([{ gpu: '0', value: 9 }]);
    expect(points.gpu_graphics_engine_activity_percent).toEqual([{ gpu: '0', value: 44 }]);
    expect(buildScrapePlan(hints).filter((p) => p.url.endsWith('/ProcessorMetrics')).length).toBe(1);
  });

  it('leaves the unitless Oem.Dell nvlink throughput unread', () => {
    const body = { Oem: { Dell: { NVLinkRxThroughput: 4000, NVLinkTxThroughput: 4000 } } };
    const points = extractPoints(body, probe());
    expect(points.gpu_nvlink_rx_bandwidth_gbps).toBeUndefined();
    expect(points.gpu_nvlink_tx_bandwidth_gbps).toBeUndefined();
  });
});

describe('psu metrics', () => {
  const powerProbe = () => buildScrapePlan(hints()).find((p) => p.url.includes('/Power'))!;
  const body = (supplies: unknown[], control: unknown[] = []) => ({ PowerSupplies: supplies, PowerControl: control });

  it('rides the power probe already fetched, adding no request', () => {
    const urls = buildScrapePlan(hints()).map((p) => p.url);
    expect(urls.filter((u) => u.includes('/Power')).length).toBe(1);
  });

  it('labels psu by the number in the supply name, matching the exporter regex', () => {
    const points = extractPoints(
      body([
        { Name: 'PS1 Status', PowerCapacityWatts: 2800 },
        { Name: 'SMCI PSU2', PowerCapacityWatts: 800 },
      ]),
      powerProbe(),
    );
    expect(points.psu_capacity_watts).toEqual([
      { psu: '1', value: 2800 },
      { psu: '2', value: 800 },
    ]);
  });

  it('falls back to position when the name carries no number', () => {
    const points = extractPoints(
      body([
        { Name: 'HpServerPowerSupply', PowerCapacityWatts: 500 },
        { Name: 'HpServerPowerSupply', PowerCapacityWatts: 500 },
      ]),
      powerProbe(),
    );
    expect(points.psu_capacity_watts?.map((p) => p.psu)).toEqual(['1', '2']);
  });

  it('emits output watts once when firmware populates both candidates', () => {
    const points = extractPoints(
      body([{ Name: 'PS1 Status', PowerOutputWatts: 302.5, LastPowerOutputWatts: 302.5 }]),
      powerProbe(),
    );
    expect(points.psu_output_watts).toEqual([{ psu: '1', value: 302.5 }]);
  });

  it('takes output watts from the legacy field when it is the only one', () => {
    const points = extractPoints(body([{ Name: 'PSU1', LastPowerOutputWatts: 64 }]), powerProbe());
    expect(points.psu_output_watts).toEqual([{ psu: '1', value: 64 }]);
  });

  it('renders health both as a gauge and as an info payload', () => {
    const points = extractPoints(body([{ Name: 'PSU1', Status: { Health: 'Critical' } }]), powerProbe());
    expect(points.psu_health_ok).toEqual([{ psu: '1', value: 0 }]);
    expect(points.psu_health_status).toEqual([{ psu: '1', value: 'Critical', info: 1 }]);
  });

  it('leaves the chassis-wide totals untagged', () => {
    const points = extractPoints(body([], [{ PowerConsumedWatts: 2051, PowerCapacityWatts: 19600 }]), powerProbe());
    expect(points.psu_total_power_consumed_watts).toEqual([{ value: 2051 }]);
    expect(points.psu_total_power_capacity_watts).toEqual([{ value: 19600 }]);
  });
});

describe('no-reading sentinel', () => {
  const probe = () => buildScrapePlan(hints())[0];

  it('drops INT32_MIN rather than publishing it as a reading', () => {
    const body = { Fans: [{ Name: 'Fan 16B', Reading: -2147483648 }] };
    expect(extractPoints(body, probe()).fan_speed_rpm).toBeUndefined();
  });

  it('keeps a genuine negative reading', () => {
    const body = { Temperatures: [{ Name: 'Inlet Temp', ReadingCelsius: -5 }] };
    expect(extractPoints(body, probe()).bmc_inlet_temperature_celsius).toEqual([{ sensor: 'Inlet Temp', value: -5 }]);
  });
});

describe('value-mapped metrics', () => {
  const path = '/redfish/v1/Systems/System.Embedded.1/Processors/Video.Slot.21-1';
  const probe = () =>
    buildScrapePlan(hints({ gpuProcessorPaths: [path] })).find(
      (p) => p.url === path && !p.url.endsWith('ProcessorMetrics'),
    )!;

  it('grades health on the exporter 0/0.5/1 scale rather than a binary ok flag', () => {
    expect(extractPoints({ Status: { Health: 'OK' } }, probe()).gpu_health_ok).toEqual([{ gpu: '0', value: 1 }]);
    expect(extractPoints({ Status: { Health: 'Warning' } }, probe()).gpu_health_ok).toEqual([{ gpu: '0', value: 0.5 }]);
    expect(extractPoints({ Status: { Health: 'Critical' } }, probe()).gpu_health_ok).toEqual([{ gpu: '0', value: 0 }]);
  });

  it('grades state on the exporter scale, treating absent as not operational', () => {
    expect(extractPoints({ Status: { State: 'Enabled' } }, probe()).gpu_state).toEqual([{ gpu: '0', value: 1 }]);
    expect(extractPoints({ Status: { State: 'StandbyOffline' } }, probe()).gpu_state).toEqual([
      { gpu: '0', value: 0.5 },
    ]);
    expect(extractPoints({ Status: { State: 'Disabled' } }, probe()).gpu_state).toEqual([{ gpu: '0', value: 0 }]);
    expect(extractPoints({ Status: { State: 'Absent' } }, probe()).gpu_state).toEqual([{ gpu: '0', value: 0 }]);
  });

  it('matches case-insensitively because the exporter lowercases the reading', () => {
    expect(extractPoints({ Status: { Health: 'critical' } }, probe()).gpu_health_ok).toEqual([{ gpu: '0', value: 0 }]);
    expect(extractPoints({ Status: { State: 'ENABLED' } }, probe()).gpu_state).toEqual([{ gpu: '0', value: 1 }]);
  });

  it('drops an unrecognised state instead of publishing it as fully healthy', () => {
    expect(extractPoints({ Status: { State: 'StandbySpare' } }, probe()).gpu_state).toBeUndefined();
    expect(extractPoints({ Status: { Health: 'Enabled' } }, probe()).gpu_health_ok).toBeUndefined();
  });

  it('drops a card whose firmware omits Status rather than grading it disabled', () => {
    const points = extractPoints({ Model: 'NVIDIA H100 80GB HBM3' }, probe());
    expect(points.gpu_state).toBeUndefined();
    expect(points.gpu_health_ok).toBeUndefined();
    expect(points.gpu_model).toEqual([{ gpu: '0', value: 'NVIDIA H100 80GB HBM3', info: 1 }]);
  });

  it('reads Status without an extra request beyond the identity probe', () => {
    const plan = buildScrapePlan(hints({ gpuProcessorPaths: [path] }));
    expect(plan.filter((p) => p.url === path)).toHaveLength(1);
  });

  it('carries no state label, unlike an info metric', () => {
    const point = extractPoints({ Status: { Health: 'Warning' } }, probe()).gpu_health_ok[0];
    expect(Object.keys(point).sort()).toEqual(['gpu', 'value']);
  });

  it('keeps the vocabularies as ordered pairs so integer-like keys cannot be reordered', () => {
    expect(REDFISH_HEALTH_MAP).toEqual([
      ['ok', 1],
      ['warning', 0.5],
      ['critical', 0],
    ]);
    expect(REDFISH_STATE_MAP[0]).toEqual(['enabled', 1]);
  });

  it('emits the exporter names, which never take an _info suffix', () => {
    expect(ALL_MEASUREMENTS).toContain('gpu_state');
    expect(ALL_MEASUREMENTS).toContain('gpu_health_ok');
    expect(INFO_MEASUREMENTS).not.toContain('gpu_health_ok');
  });
});

describe('cpu inventory and status', () => {
  const plan = (paths: string[]) => buildScrapePlan(hints({ cpuProcessorPaths: paths }));
  const probeFor = (paths: string[], suffix: string) => plan(paths).find((p) => p.url.endsWith(suffix))!;
  const cpuLabels = (paths: string[]) => plan(paths).flatMap((p) => (p.tags.cpu === undefined ? [] : [p.tags.cpu]));

  it('labels sockets 1-based, matching the exporter item names', () => {
    const paths = ['/redfish/v1/Systems/1/Processors/CPU0', '/redfish/v1/Systems/1/Processors/CPU1'];
    expect(probeFor(paths, 'CPU0').tags.cpu).toBe('1');
    expect(probeFor(paths, 'CPU1').tags.cpu).toBe('2');
  });

  it('keeps two sockets apart when their ids share a first integer', () => {
    const paths = [
      '/redfish/v1/Systems/Self/Processors/DevType1_CPU0',
      '/redfish/v1/Systems/Self/Processors/DevType1_CPU1',
    ];
    expect(cpuLabels(paths)).toEqual(['1', '2']);
  });

  it('labels bare numeric and dotted socket ids the same way', () => {
    const bare = ['/redfish/v1/Systems/1/Processors/1', '/redfish/v1/Systems/1/Processors/2'];
    const dotted = [
      '/redfish/v1/Systems/System.Embedded.1/Processors/CPU.Socket.1',
      '/redfish/v1/Systems/System.Embedded.1/Processors/CPU.Socket.2',
    ];
    expect(cpuLabels(bare)).toEqual(['1', '2']);
    expect(cpuLabels(dotted)).toEqual(['1', '2']);
  });

  it('orders sockets numerically, not lexically, past nine', () => {
    const paths = Array.from({ length: 10 }, (_, i) => `/redfish/v1/Systems/1/Processors/CPU${i + 1}`);
    expect(plan(paths).find((p) => p.url.endsWith('CPU10'))?.tags.cpu).toBe('10');
  });

  it('grades health and state on the same scale as the gpu family', () => {
    const paths = ['/redfish/v1/Systems/1/Processors/1'];
    const points = extractPoints({ Status: { State: 'Enabled', Health: 'Critical' } }, probeFor(paths, '/1'));
    expect(points.cpu_state).toEqual([{ cpu: '1', value: 1 }]);
    expect(points.cpu_health_ok).toEqual([{ cpu: '1', value: 0 }]);
  });

  it('carries model and manufacturer as info payloads', () => {
    const paths = ['/redfish/v1/Systems/1/Processors/1'];
    const points = extractPoints({ Model: 'AMD EPYC 9334', Manufacturer: 'AMD' }, probeFor(paths, '/1'));
    expect(points.cpu_model).toEqual([{ cpu: '1', value: 'AMD EPYC 9334', info: 1 }]);
    expect(points.cpu_manufacturer).toEqual([{ cpu: '1', value: 'AMD', info: 1 }]);
  });

  it('keeps health when firmware omits State, as ilo4 does', () => {
    const paths = ['/redfish/v1/Systems/1/Processors/1'];
    const points = extractPoints({ Status: { Health: 'OK' } }, probeFor(paths, '/1'));
    expect(points.cpu_health_ok).toEqual([{ cpu: '1', value: 1 }]);
    expect(points.cpu_state).toBeUndefined();
  });

  it('adds no probe when the device exposes no cpu members', () => {
    expect(buildScrapePlan(hints()).some((p) => p.extracts.some((e) => e.measurement === 'cpu_state'))).toBe(false);
  });
});

describe('buildGroupedScrapePlan', () => {
  it('partitions the plan into sensors, health, and inventory tiers', () => {
    const grouped = buildGroupedScrapePlan(hints());
    expect(Object.keys(grouped).sort()).toEqual(['health', 'inventory', 'sensors']);
    expect(urls(grouped.sensors)).toEqual(['/redfish/v1/Chassis/1/Thermal', '/redfish/v1/Chassis/1/Power']);
    expect(grouped.health).toEqual([]);
  });

  it('routes drive and nic probes to health, keeping them out of sensors', () => {
    const grouped = buildGroupedScrapePlan(
      hints({
        drivePaths: ['/redfish/v1/Systems/1/Storage/C1/Drives/Drive.Bay_0'],
        nicPaths: ['/redfish/v1/Systems/1/EthernetInterfaces/NIC.1'],
      }),
    );
    expect(urls(grouped.health)).toEqual([
      '/redfish/v1/Systems/1/Storage/C1/Drives/Drive.Bay_0',
      '/redfish/v1/Systems/1/EthernetInterfaces/NIC.1',
    ]);
    expect(urls(grouped.sensors).some((u) => u.includes('/Drives/') || u.includes('/EthernetInterfaces/'))).toBe(false);
  });

  it('splits gpu processor metrics into sensors and processor info into inventory', () => {
    const grouped = buildGroupedScrapePlan(hints({ gpuProcessorPaths: ['/redfish/v1/Systems/1/Processors/GPU_1'] }));
    expect(urls(grouped.sensors)).toContain('/redfish/v1/Systems/1/Processors/GPU_1/ProcessorMetrics');
    expect(urls(grouped.inventory)).toContain('/redfish/v1/Systems/1/Processors/GPU_1');
  });
});
