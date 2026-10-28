import { describe, expect, it } from 'vitest';

import { bmcCredentials } from '../../../common/bmc.types';
import {
  GpuLayout,
  RecordedProbeClient,
  RedfishDeviceVendorHints,
  defaultVendorHints,
  extractChassisMemberIds,
  identifyVendor,
  memberCount,
  pickBaselineChassisId,
  pickHgxChassisIds,
  unrecognizedChassisMembers,
} from '../redfish-device-vendor-hints';

const AMI_HMC_MEMBERS = [
  'BMC_0',
  'EROT',
  ...Array.from({ length: 8 }, (_, n) => `OAM_${n}`),
  ...Array.from({ length: 8 }, (_, n) => `RETIMER_${n}`),
  'SMC_FPGA',
  'UBB',
  'UBB_FPGA',
];

const CREDS = bmcCredentials('10.0.0.1', 'u', 'p');

describe('memberCount', () => {
  it('uses Members@odata.count when integer', () => {
    expect(memberCount({ 'Members@odata.count': 8, Members: [] })).toBe(8);
  });

  it('falls back to Members length when count missing', () => {
    expect(memberCount({ Members: [{}, {}, {}] })).toBe(3);
  });

  it('falls back to length when count is non-integer', () => {
    expect(memberCount({ 'Members@odata.count': 'lots', Members: [{}, {}] })).toBe(2);
  });

  it('returns 0 when absent or malformed', () => {
    expect(memberCount({})).toBe(0);
    expect(memberCount({ Members: 'nope' })).toBe(0);
  });
});

describe('extractChassisMemberIds', () => {
  it('skips non-dict members', () => {
    const coll = {
      Members: [
        { '@odata.id': '/redfish/v1/Chassis/1' },
        'bogus',
        null,
        { '@odata.id': '/redfish/v1/Chassis/HGX_GPU_0/' },
      ],
    };
    expect(extractChassisMemberIds(coll)).toEqual(['1', 'HGX_GPU_0']);
  });

  it('strips url prefix and trailing slash', () => {
    const coll = {
      Members: [
        { '@odata.id': '/redfish/v1/Chassis/1' },
        { '@odata.id': '/redfish/v1/Chassis/HGX_GPU_0' },
        { '@odata.id': '/redfish/v1/Chassis/HGX_GPU_SXM_1/' },
      ],
    };
    expect(extractChassisMemberIds(coll)).toEqual(['1', 'HGX_GPU_0', 'HGX_GPU_SXM_1']);
  });
});

describe('identifyVendor', () => {
  it.each<[Record<string, unknown>, string]>([
    [{ Vendor: 'Dell' }, 'dell'],
    [{ Vendor: 'Lenovo' }, 'lenovo'],
    [{ Vendor: 'Supermicro' }, 'supermicro'],
    [{ Vendor: 'Cisco Systems Inc' }, 'cisco'],
    [{ Vendor: null, Oem: { Hp: {} } }, 'hp'],
    [{ Vendor: null, Oem: { Public: { Manufacturer: 'AIVRES' } } }, 'aivres'],
    [{ Vendor: null, Oem: {} }, ''],
  ])('%j → %s', (root, expected) => {
    expect(identifyVendor(root).vendor).toBe(expected);
  });

  it('handles null manufacturer', () => {
    expect(identifyVendor({ Vendor: null, Oem: { Public: { Manufacturer: null } } }).vendor).toBe('');
  });
});

describe('pickBaselineChassisId', () => {
  it('picks "1" when present', () => {
    expect(pickBaselineChassisId(['1', 'HGX_GPU_0', 'HGX_GPU_1'])).toBe('1');
  });

  it('Dell style', () => {
    expect(pickBaselineChassisId(['System.Embedded.1', 'Enclosure.Internal.0-1'])).toBe('System.Embedded.1');
  });

  it('Cisco style', () => {
    expect(pickBaselineChassisId(['chassis', 'GPU_1', 'GPU_2'])).toBe('chassis');
  });

  it('AMI Self', () => {
    expect(pickBaselineChassisId(['Self', 'HGX_GPU_SXM_1'])).toBe('Self');
  });

  it('priority order: "1" wins', () => {
    expect(pickBaselineChassisId(['chassis', '1'])).toBe('1');
  });

  it('falls back to "1" when nothing matches', () => {
    expect(pickBaselineChassisId(['MainChassis', 'GPU_Sled'])).toBe('1');
  });

  it('resolves the lone non-accelerator member on an AMI MI300X HMC', () => {
    expect(pickBaselineChassisId(AMI_HMC_MEMBERS)).toBe('BMC_0');
  });

  it('stays with "1" when two non-accelerator members are ambiguous', () => {
    expect(pickBaselineChassisId(['BMC_0', 'HostChassis', 'OAM_0'])).toBe('1');
  });
});

describe('unrecognizedChassisMembers', () => {
  it('accounts for every member of the characterised AMI MI300X HMC', () => {
    expect(unrecognizedChassisMembers(AMI_HMC_MEMBERS, 'BMC_0')).toEqual([]);
  });

  it('flags an unknown chassis type that may carry ungathered telemetry', () => {
    expect(unrecognizedChassisMembers([...AMI_HMC_MEMBERS, 'DPU_0', 'CXL_1'], 'BMC_0')).toEqual(['DPU_0', 'CXL_1']);
  });

  it('stays silent for conventional vendors whose baseline is a known id', () => {
    expect(unrecognizedChassisMembers(['System.Embedded.1', 'Enclosure.Internal.0-1'], 'System.Embedded.1')).toEqual(
      [],
    );
    expect(unrecognizedChassisMembers(['1', 'HGX_GPU_0'], '1')).toEqual([]);
  });
});

describe('pickHgxChassisIds', () => {
  it('plain only', () => {
    expect(pickHgxChassisIds(['HGX_GPU_0', 'HGX_GPU_1', 'HGX_GPU_2', '1'])).toEqual([
      'HGX_GPU_0',
      'HGX_GPU_1',
      'HGX_GPU_2',
    ]);
  });

  it('sxm only', () => {
    expect(pickHgxChassisIds(['HGX_GPU_SXM_1', 'HGX_GPU_SXM_2', '1'])).toEqual(['HGX_GPU_SXM_1', 'HGX_GPU_SXM_2']);
  });

  it('both forms prefers plain', () => {
    const memberIds = [
      ...Array.from({ length: 8 }, (_, n) => `HGX_GPU_${n}`),
      ...Array.from({ length: 8 }, (_, n) => `HGX_GPU_SXM_${n + 1}`),
      '1',
    ];
    const result = pickHgxChassisIds(memberIds);
    expect(result).toEqual(Array.from({ length: 8 }, (_, n) => `HGX_GPU_${n}`));
    expect(result.some((c) => c.includes('SXM'))).toBe(false);
  });

  it('neither returns empty', () => {
    expect(pickHgxChassisIds(['1', 'Self', 'DC_SCM'])).toEqual([]);
  });
});

describe('RedfishDeviceVendorHints failure modes', () => {
  it('unreachable root returns defaults', async () => {
    const probe = new RecordedProbeClient({});
    const d = new RedfishDeviceVendorHints(probe);
    expect(await d.get('d1', CREDS)).toEqual(defaultVendorHints());
  });

  it('unknown vendor falls back gracefully', async () => {
    const probe = new RecordedProbeClient({
      '/redfish/v1/': { Vendor: 'FutureBmcCo', RedfishVersion: '1.99.0' },
      '/redfish/v1/Chassis': { Members: [{ '@odata.id': '/redfish/v1/Chassis/1' }] },
    });
    const d = new RedfishDeviceVendorHints(probe);
    const hints = await d.get('d1', CREDS);
    expect(hints.baselineChassisId).toBe('1');
    expect(hints.gpuLayout).toBe(GpuLayout.NONE);
  });

  it('targets the host baseboard chassis on an AMI MI300X HMC that lists no Self/1 chassis', async () => {
    const chassisMembers = [
      'BMC_0',
      'EROT',
      ...Array.from({ length: 8 }, (_, n) => `OAM_${n}`),
      ...Array.from({ length: 8 }, (_, n) => `RETIMER_${n}`),
      'SMC_FPGA',
      'UBB',
      'UBB_FPGA',
    ];
    const probe = new RecordedProbeClient({
      '/redfish/v1/': { Vendor: 'AMI', RedfishVersion: '1.15.1', Oem: { Ami: {} } },
      '/redfish/v1/Chassis': {
        Members: chassisMembers.map((id) => ({ '@odata.id': `/redfish/v1/Chassis/${id}` })),
      },
      '/redfish/v1/Systems': { Members: [{ '@odata.id': '/redfish/v1/Systems/System_0' }] },
      '/redfish/v1/Systems/System_0/Processors': {
        Members: [
          { '@odata.id': '/redfish/v1/Systems/System_0/Processors/DevType1_CPU0' },
          { '@odata.id': '/redfish/v1/Systems/System_0/Processors/DevType1_CPU1' },
        ],
      },
    });
    const hints = await new RedfishDeviceVendorHints(probe).get('cpu-2', CREDS);
    expect(hints.baselineChassisId).toBe('BMC_0');
    expect(hints.gpuLayout).toBe(GpuLayout.NONE);
    expect(hints.cpuProcessorPaths).toEqual([
      '/redfish/v1/Systems/System_0/Processors/DevType1_CPU0',
      '/redfish/v1/Systems/System_0/Processors/DevType1_CPU1',
    ]);
  });

  it('skips the accelerator baseboard system so slow GPU endpoints cannot stall discovery', async () => {
    const probe = new RecordedProbeClient({
      '/redfish/v1/': { Vendor: 'AMI', RedfishVersion: '1.15.1', Oem: { Ami: {} } },
      '/redfish/v1/Chassis': {
        Members: ['BMC_0', 'OAM_0', 'UBB'].map((id) => ({ '@odata.id': `/redfish/v1/Chassis/${id}` })),
      },
      '/redfish/v1/Systems': {
        Members: [{ '@odata.id': '/redfish/v1/Systems/System_0' }, { '@odata.id': '/redfish/v1/Systems/UBB' }],
      },
      '/redfish/v1/Systems/System_0/Processors': {
        Members: [{ '@odata.id': '/redfish/v1/Systems/System_0/Processors/DevType1_CPU0' }],
      },
    });
    await new RedfishDeviceVendorHints(probe).get('cpu-2', CREDS);
    expect(probe.calls).toContain('/redfish/v1/Systems/System_0/Processors');
    expect(probe.calls.some((c) => c.startsWith('/redfish/v1/Systems/UBB'))).toBe(false);
  });

  it('skips the HGX GPU baseboard system so its absent NIC/storage endpoints are never probed', async () => {
    const probe = new RecordedProbeClient({
      '/redfish/v1/': { Vendor: 'AMI', RedfishVersion: '1.15.1', Oem: { Ami: {} } },
      '/redfish/v1/Chassis': {
        Members: ['BMC_0', 'HGX_GPU_0'].map((id) => ({ '@odata.id': `/redfish/v1/Chassis/${id}` })),
      },
      '/redfish/v1/Systems': {
        Members: [{ '@odata.id': '/redfish/v1/Systems/1' }, { '@odata.id': '/redfish/v1/Systems/HGX_Baseboard_0' }],
      },
      '/redfish/v1/Systems/1/Processors': {
        Members: [{ '@odata.id': '/redfish/v1/Systems/1/Processors/CPU0' }],
      },
    });
    await new RedfishDeviceVendorHints(probe).get('gpu-host', CREDS);
    expect(probe.calls).toContain('/redfish/v1/Systems/1/Processors');
    expect(probe.calls.some((c) => c.startsWith('/redfish/v1/Systems/HGX_Baseboard_0'))).toBe(false);
  });

  it('falls back to chassis NetworkAdapters NetworkPorts when EthernetInterfaces is absent', async () => {
    const probe = new RecordedProbeClient({
      '/redfish/v1/': { Vendor: 'Cisco' },
      '/redfish/v1/Chassis': { Members: [{ '@odata.id': '/redfish/v1/Chassis/chassis' }] },
      '/redfish/v1/Systems': { Members: [{ '@odata.id': '/redfish/v1/Systems/system' }] },
      '/redfish/v1/Systems/system/Processors': {
        Members: [{ '@odata.id': '/redfish/v1/Systems/system/Processors/CPU1' }],
      },
      '/redfish/v1/Chassis/chassis/NetworkAdapters': {
        Members: [{ '@odata.id': '/redfish/v1/Chassis/chassis/NetworkAdapters/OCP_NIC' }],
      },
      '/redfish/v1/Chassis/chassis/NetworkAdapters/OCP_NIC/NetworkPorts': {
        Members: [
          { '@odata.id': '/redfish/v1/Chassis/chassis/NetworkAdapters/OCP_NIC/NetworkPorts/NetworkPort_0' },
          { '@odata.id': '/redfish/v1/Chassis/chassis/NetworkAdapters/OCP_NIC/NetworkPorts/NetworkPort_1' },
        ],
      },
    });
    const hints = await new RedfishDeviceVendorHints(probe).get('cisco-1', CREDS);
    expect(hints.nicPaths).toEqual([
      '/redfish/v1/Chassis/chassis/NetworkAdapters/OCP_NIC/NetworkPorts/NetworkPort_0',
      '/redfish/v1/Chassis/chassis/NetworkAdapters/OCP_NIC/NetworkPorts/NetworkPort_1',
    ]);
  });

  it('does not walk NetworkAdapters when EthernetInterfaces already resolved a nic', async () => {
    const probe = new RecordedProbeClient({
      '/redfish/v1/': { Vendor: 'Dell' },
      '/redfish/v1/Chassis': { Members: [{ '@odata.id': '/redfish/v1/Chassis/System.Embedded.1' }] },
      '/redfish/v1/Systems': { Members: [{ '@odata.id': '/redfish/v1/Systems/System.Embedded.1' }] },
      '/redfish/v1/Systems/System.Embedded.1/EthernetInterfaces': {
        Members: [{ '@odata.id': '/redfish/v1/Systems/System.Embedded.1/EthernetInterfaces/NIC.1' }],
      },
    });
    const hints = await new RedfishDeviceVendorHints(probe).get('dell-1', CREDS);
    expect(hints.nicPaths).toEqual(['/redfish/v1/Systems/System.Embedded.1/EthernetInterfaces/NIC.1']);
    expect(probe.calls.some((c) => c.includes('/NetworkAdapters'))).toBe(false);
  });

  it('resolves Lenovo XCC GPU temp sensors from PCIe-slot sensors via each GPU processor', async () => {
    const probe = new RecordedProbeClient({
      '/redfish/v1/': { Vendor: 'Lenovo' },
      '/redfish/v1/Chassis': { Members: [{ '@odata.id': '/redfish/v1/Chassis/1' }] },
      '/redfish/v1/Systems': { Members: [{ '@odata.id': '/redfish/v1/Systems/1' }] },
      '/redfish/v1/Systems/1/Processors': {
        Members: [
          { '@odata.id': '/redfish/v1/Systems/1/Processors/1' },
          { '@odata.id': '/redfish/v1/Systems/1/Processors/2' },
          { '@odata.id': '/redfish/v1/Systems/1/Processors/GPU1' },
          { '@odata.id': '/redfish/v1/Systems/1/Processors/GPU2' },
        ],
      },
      '/redfish/v1/Systems/1/Processors/GPU1': {
        Links: { PCIeDevice: { '@odata.id': '/redfish/v1/Chassis/1/PCIeDevices/slot_17' } },
      },
      '/redfish/v1/Systems/1/Processors/GPU2': {
        Links: { PCIeDevice: { '@odata.id': '/redfish/v1/Chassis/1/PCIeDevices/slot_18' } },
      },
      '/redfish/v1/Chassis/1/Sensors?$expand=.($levels=1)': {
        Members: [
          { '@odata.id': '/redfish/v1/Chassis/1/Sensors/149L0', ReadingType: 'Temperature', Name: 'Exhaust Temp' },
          { '@odata.id': '/redfish/v1/Chassis/1/Sensors/90L0', ReadingType: 'Temperature', Name: 'PCIe 17 Temp' },
          { '@odata.id': '/redfish/v1/Chassis/1/Sensors/91L0', ReadingType: 'Temperature', Name: 'PCIe 18 Temp' },
          { '@odata.id': '/redfish/v1/Chassis/1/Sensors/90L3', ReadingType: 'Temperature', Name: 'PCIe 17 OverTemp' },
        ],
      },
    });
    const hints = await new RedfishDeviceVendorHints(probe).get('cpu-3', CREDS);
    expect(hints.gpuLayout).toBe(GpuLayout.LENOVO_XCC);
    expect(hints.gpuCount).toBe(2);
    expect(hints.gpuTempSensorPaths).toEqual([
      '/redfish/v1/Chassis/1/Sensors/90L0',
      '/redfish/v1/Chassis/1/Sensors/91L0',
    ]);
  });

  it('leaves Lenovo XCC GPU temp paths empty when no PCIe-slot sensor matches', async () => {
    const probe = new RecordedProbeClient({
      '/redfish/v1/': { Vendor: 'Lenovo' },
      '/redfish/v1/Chassis': { Members: [{ '@odata.id': '/redfish/v1/Chassis/1' }] },
      '/redfish/v1/Systems': { Members: [{ '@odata.id': '/redfish/v1/Systems/1' }] },
      '/redfish/v1/Systems/1/Processors': {
        Members: [{ '@odata.id': '/redfish/v1/Systems/1/Processors/GPU1' }],
      },
      '/redfish/v1/Systems/1/Processors/GPU1': {
        Links: { PCIeDevice: { '@odata.id': '/redfish/v1/Chassis/1/PCIeDevices/slot_17' } },
      },
      '/redfish/v1/Chassis/1/Sensors?$expand=.($levels=1)': {
        Members: [
          { '@odata.id': '/redfish/v1/Chassis/1/Sensors/90L0', ReadingType: 'Temperature', Name: 'CPU 1 Temp' },
        ],
      },
    });
    const hints = await new RedfishDeviceVendorHints(probe).get('cpu-3', CREDS);
    expect(hints.gpuCount).toBe(1);
    expect(hints.gpuTempSensorPaths).toEqual(['']);
  });
});

describe('RecordedProbeClient', () => {
  it('records calls', async () => {
    const probe = new RecordedProbeClient({ '/x': { y: 1 } });
    await probe.get('1.1.1.1', '/x', { username: 'u', password: 'p' });
    expect(probe.calls).toEqual(['/x']);
  });

  it('rejects password if configured', async () => {
    const probe = new RecordedProbeClient({ '/x': { y: 1 } }, { rejectAuthForPassword: 'rotated' });
    const result = await probe.get('1.1.1.1', '/x', { username: 'u', password: 'rotated' });
    expect(result).toBeNull();
    expect(probe.authRejected).toBe(true);
  });

  it('resetAuth clears the flag', () => {
    const probe = new RecordedProbeClient({});
    probe.authRejected = true;
    probe.resetAuth();
    expect(probe.authRejected).toBe(false);
  });

  it('empty body recording surfaces as null', async () => {
    const probe = new RecordedProbeClient({ '/x': {} });
    const result = await probe.get('1.1.1.1', '/x', { username: 'u', password: 'p' });
    expect(result).toBeNull();
  });
});
