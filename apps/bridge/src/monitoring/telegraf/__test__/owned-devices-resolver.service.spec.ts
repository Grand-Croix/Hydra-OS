import { describe, expect, it } from 'vitest';

import { classifyRole, extractRole } from '@repo/monitoring-common';

import { bmcCredentials, type BmcCredentials } from '../../../common/bmc.types';
import { listOwnedDevices } from '../owned-devices-resolver';
import { OwnedDevicesResolverService } from '../owned-devices-resolver.service';
import { classifyPduVendor } from '../pdu-snmp-profiles';
import type {
  ActiveDevicesPort,
  BmcCredentialsLookupPort,
  BridgePartitionerPort,
  InfraTargetsPort,
  PduVendorClassifierPort,
  SensorDemotionPort,
  TelegrafConfigWriterLogger,
} from '../telegraf-config-writer.types';

const SILENT_LOGGER: TelegrafConfigWriterLogger = {
  info: async () => {},
  warning: async () => {},
};

const INFRA_TARGETS: InfraTargetsPort = {
  extractRole: (data) => extractRole(data),
  classifyRole: (role) => classifyRole(role),
};

const PDU_CLASSIFIER: PduVendorClassifierPort = {
  classifyPduVendor: (data) => classifyPduVendor(data),
};

function mgmtInterfaces(ip: string): Array<Record<string, unknown>> {
  return [{ mgmt_only: true, ip_addresses: [{ address: `${ip}/24` }] }];
}

function partitioner(owned: Set<string>): BridgePartitionerPort {
  return { owns: (id) => owned.has(id) };
}

function staticCreds(table: Record<string, BmcCredentials>): BmcCredentialsLookupPort {
  return { get: async (id) => table[id] ?? null };
}

function activeDevices(ids: string[], data: Record<string, Record<string, unknown>>): ActiveDevicesPort {
  return {
    iterActiveDeviceIds: async function* () {
      for (const id of ids) yield id;
    },
    getCachedDeviceData: async (id) => data[id] ?? null,
  };
}

function makeResolver(options: {
  owned: Set<string>;
  ids: string[];
  creds?: Record<string, BmcCredentials>;
  data?: Record<string, Record<string, unknown>>;
}): OwnedDevicesResolverService {
  return new OwnedDevicesResolverService(
    partitioner(options.owned),
    staticCreds(options.creds ?? {}),
    activeDevices(options.ids, options.data ?? {}),
    INFRA_TARGETS,
    PDU_CLASSIFIER,
    SILENT_LOGGER,
  );
}

describe('OwnedDevicesResolverService.listOwned', () => {
  it('resolves a server to its sealed BMC ip', async () => {
    const resolver = makeResolver({
      owned: new Set(['42']),
      ids: ['42'],
      creds: { '42': bmcCredentials('10.0.0.9', 'root', 'secret') },
      data: { '42': { role: { slug: 'server' } } },
    });

    const devices = await resolver.listOwned();

    expect(devices).toEqual([
      {
        device_id: '42',
        kind: 'server',
        pdu_profile: null,
        bmc_ip: '10.0.0.9',
        address_families: ['ipmi'],
        icmp_addresses: { ipmi: '10.0.0.9' },
        monitoring_tier: 'full',
        sensors_disabled: false,
      },
    ]);
  });

  it('excludes a server with no resolvable credentials', async () => {
    const resolver = makeResolver({
      owned: new Set(['42']),
      ids: ['42'],
      data: { '42': { role: { slug: 'server' } } },
    });

    expect(await resolver.listOwned()).toEqual([]);
  });

  it('resolves a PDU to its vendor profile and mgmt ip', async () => {
    const resolver = makeResolver({
      owned: new Set(['pdu-1']),
      ids: ['pdu-1'],
      data: {
        'pdu-1': {
          role: { slug: 'pdu' },
          device_type: { slug: 'vertiv-geist-imd', manufacturer: { slug: 'vertiv' } },
          interfaces: mgmtInterfaces('10.4.0.2'),
        },
      },
    });

    const [device] = await resolver.listOwned();

    expect(device).toMatchObject({ device_id: 'pdu-1', kind: 'pdu', pdu_profile: 'vertiv-geist', bmc_ip: '10.4.0.2' });
  });

  it('excludes devices this bridge does not own', async () => {
    const resolver = makeResolver({
      owned: new Set(['42']),
      ids: ['42', '99'],
      creds: {
        '42': bmcCredentials('10.0.0.9', 'root', 'secret'),
        '99': bmcCredentials('10.0.0.10', 'root', 'secret'),
      },
      data: { '42': { role: { slug: 'server' } }, '99': { role: { slug: 'server' } } },
    });

    const devices = await resolver.listOwned();

    expect(devices.map((d) => d.device_id)).toEqual(['42']);
  });

  it('excludes switches, which have no scrape plan yet', async () => {
    const resolver = makeResolver({
      owned: new Set(['sw-1']),
      ids: ['sw-1'],
      data: {
        'sw-1': {
          role: { slug: 'network-switch' },
          device_type: { slug: 'mikrotik-crs354' },
          interfaces: mgmtInterfaces('10.9.0.2'),
        },
      },
    });

    expect(await resolver.listOwned()).toEqual([]);
  });
});

describe('listOwnedDevices sensor demotion', () => {
  it('marks a demoted device sensors_disabled and leaves siblings enabled', async () => {
    const demoted: SensorDemotionPort = { isDemoted: async (id) => id === '42' };
    const devices = await listOwnedDevices({
      partitioner: partitioner(new Set(['42', '7'])),
      credsLookup: staticCreds({
        '42': bmcCredentials('10.0.0.9', 'root', 'secret'),
        '7': bmcCredentials('10.0.0.7', 'root', 'secret'),
      }),
      activeDevices: activeDevices(['42', '7'], {
        '42': { role: { slug: 'server' } },
        '7': { role: { slug: 'server' } },
      }),
      infraTargets: INFRA_TARGETS,
      pduClassifier: PDU_CLASSIFIER,
      sensorDemotion: demoted,
      logger: SILENT_LOGGER,
      jobId: '',
      appClassName: 'test',
      warnedNoScrapeTarget: new Set<string>(),
    });
    const byId = Object.fromEntries(devices.map((d) => [d.device_id, d.sensors_disabled]));
    expect(byId['42']).toBe(true);
    expect(byId['7']).toBe(false);
  });
});
