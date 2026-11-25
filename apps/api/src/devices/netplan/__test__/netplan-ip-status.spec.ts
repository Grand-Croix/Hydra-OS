/**
 * IPAM status rule for every in-process netplan path: a DEPRECATED interface IP renders exactly as if it were not
 * assigned, the way zone controller DHCP reservations and DNS already treat it, while RESERVED and DHCP addresses keep
 * rendering. Rendered through the real `NetplanService`, so a path that skips the filter fails here.
 */
import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  DeviceRole,
  InterfaceType,
  IpStatus,
  ServerLifecycleStatus,
  TagObjectType,
  ZoneNetworkType,
} from '@repo/database';
import { load } from 'js-yaml';
import { ContextService } from 'src/common/context/context.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { DeviceContextBuilder } from '../../device-context/device-context.builder';
import type { DeviceContext } from '../../device-context/device-context.types';
import { NetplanService, type NetplanPhase } from '../netplan.service';
import { withoutDeprecatedIps } from '../network-plan';

interface IpFixture {
  address: string;
  status?: IpStatus;
}

interface IfaceFixture {
  name: string;
  mac?: string | null;
  type?: InterfaceType;
  tags?: string[];
  ips?: IpFixture[];
}

interface PrefixFixture {
  cidr: string;
  gateway?: string;
  bond?: Record<string, unknown>;
}

interface Fixture {
  zone: ZoneNetworkType;
  lifecycle?: ServerLifecycleStatus;
  interfaces: IfaceFixture[];
  prefixes: PrefixFixture[];
}

function build(fix: Fixture): DeviceContext {
  const prefixes = fix.prefixes.map((p, index) => ({
    id: `prefix-${index}`,
    prefix: p.cidr,
    organizationId: 'org-1',
    vrfId: null,
    vlan: null,
    bondParameters: p.bond ?? null,
    prefixRole: null,
    gateways: p.gateway
      ? [
          {
            vrfId: null,
            routingPriority: null,
            gatewayIp: { address: `${p.gateway}/${p.cidr.split('/')[1]}`, routingPrefix: null },
          },
        ]
      : [],
  }));
  return {
    device: {
      id: 'device-1',
      name: 'device-1',
      role: DeviceRole.Server,
      netplanOverride: null,
      zone: {
        networkType: fix.zone,
        eastWestNetworkType: null,
        dnsUpstreamResolvers: [],
      },
      server: {
        lifecycleStatus: fix.lifecycle ?? ServerLifecycleStatus.PROVISIONED,
        netplanOverride: null,
        deployments: [],
      },
      interfaces: fix.interfaces.map((iface, index) => ({
        id: `iface-${index}`,
        name: iface.name,
        type: iface.type ?? InterfaceType.ETHERNET_25G,
        enabled: true,
        markConnected: true,
        mgmtOnly: false,
        macAddress: iface.mac === undefined ? `aa:bb:cc:00:00:${String(index).padStart(2, '0')}` : iface.mac,
        mtu: null,
        lagId: null,
        parent: null,
        parentId: null,
        ipAddresses: (iface.ips ?? []).map((ip, ipIndex) => ({
          id: `ip-${index}-${ipIndex}`,
          address: ip.address,
          vrfId: null,
          routingPrefix: null,
          ...(ip.status ? { status: ip.status } : {}),
        })),
      })),
    },
    ipam: {
      prefixes,
      gateways: [],
      vlans: [],
      vrfs: [],
      l3RouteIps: [],
      vrfPrefixes: [],
    },
    tagAssignments: fix.interfaces.flatMap((iface, index) =>
      (iface.tags ?? []).map((slug) => ({
        objectType: TagObjectType.INTERFACE,
        objectId: `iface-${index}`,
        tag: { slug },
      })),
    ),
    cabledInterfaceIds: [],
    prefixByIpId: {},
  } as unknown as DeviceContext;
}

// the reference for "behaves as if unassigned": the same device with the DEPRECATED IPs never loaded
function deprecatedRemoved(fix: Fixture): Fixture {
  return {
    ...fix,
    interfaces: fix.interfaces.map((iface) => ({
      ...iface,
      ips: (iface.ips ?? []).filter((ip) => ip.status !== IpStatus.DEPRECATED),
    })),
  };
}

// what the hub rendered before the rule existed: the DEPRECATED IP counted like any other
function preChange(fix: Fixture): Fixture {
  return {
    ...fix,
    interfaces: fix.interfaces.map((iface) => ({
      ...iface,
      ips: (iface.ips ?? []).map((ip) => (ip.status === IpStatus.DEPRECATED ? { ...ip, status: IpStatus.ACTIVE } : ip)),
    })),
  };
}

const PATHS = {
  flat: { zone: ZoneNetworkType.FLAT },
  VPC: { zone: ZoneNetworkType.VPC },
} as const;
type PathName = keyof typeof PATHS;
const ALL_PATHS: PathName[] = ['flat', 'VPC'];
const VPC_PATHS: PathName[] = ['VPC'];
const PHASES: NetplanPhase[] = ['live', 'deploy'];
const pathsAndPhases = (paths: PathName[]) => paths.flatMap((path) => PHASES.map((phase) => [path, phase] as const));

const LACP = { mode: '802.3ad' };

function twoAddressDevice(path: PathName, secondStatus: IpStatus): Fixture {
  return {
    ...PATHS[path],
    interfaces: [
      {
        name: 'eth0',
        ips: [
          { address: '10.0.0.5/24', status: IpStatus.ACTIVE },
          { address: '10.0.0.6/24', status: secondStatus },
        ],
      },
    ],
    prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1' }],
  };
}

describe('netplan IPAM status rule', () => {
  let service: NetplanService;
  let mockBuild: Mock;

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    mockBuild = vi.fn();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NetplanService,
        { provide: DeviceContextBuilder, useValue: { build: mockBuild } },
        { provide: ContextService, useValue: { organizationId: 'org-1' } },
        { provide: PrismaClient, useValue: {} },
        {
          provide: `LoggerService${NetplanService.name}`,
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
    service = module.get(NetplanService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function render(fix: Fixture, phase: NetplanPhase): Promise<string> {
    mockBuild.mockResolvedValue(build(fix));
    return service.renderForDevice('device-1', phase);
  }

  async function renderParsed(fix: Fixture, phase: NetplanPhase): Promise<unknown> {
    return load(await render(fix, phase));
  }

  async function expectRendersAsIfUnassigned(fix: Fixture, phase: NetplanPhase): Promise<string> {
    const yaml = await render(fix, phase);
    expect(yaml).toBe(await render(deprecatedRemoved(fix), phase));
    return yaml;
  }

  describe('withoutDeprecatedIps', () => {
    it('returns an equal context, with no added or dropped keys, when nothing is DEPRECATED', () => {
      const active = build(twoAddressDevice('flat', IpStatus.ACTIVE));
      expect(withoutDeprecatedIps(active)).toStrictEqual(active);

      const noStatus = build({
        ...PATHS['flat'],
        interfaces: [{ name: 'eth0', ips: [{ address: '10.0.0.5/24' }, { address: '10.0.0.6/24' }] }],
        prefixes: [{ cidr: '10.0.0.0/24' }],
      });
      expect(withoutDeprecatedIps(noStatus)).toStrictEqual(noStatus);
    });

    it('leaves the built context untouched so other readers of it still see every address', () => {
      const ctx = build(twoAddressDevice('flat', IpStatus.DEPRECATED));
      const filtered = withoutDeprecatedIps(ctx);

      expect(filtered.device.interfaces[0]!.ipAddresses.map((ip) => ip.address)).toEqual(['10.0.0.5/24']);
      expect(ctx.device.interfaces[0]!.ipAddresses.map((ip) => ip.address)).toEqual(['10.0.0.5/24', '10.0.0.6/24']);
    });
  });

  it.each(pathsAndPhases(ALL_PATHS))(
    'drops a deprecated address but keeps the active one on the same interface (%s, %s)',
    async (path, phase) => {
      const yaml = await expectRendersAsIfUnassigned(twoAddressDevice(path, IpStatus.DEPRECATED), phase);
      expect(yaml).toContain('10.0.0.5/24');
      expect(yaml).not.toContain('10.0.0.6');
    },
  );

  it.each(
    pathsAndPhases(ALL_PATHS).flatMap(([path, phase]) =>
      [IpStatus.RESERVED, IpStatus.DHCP].map((status) => [status, path, phase] as const),
    ),
  )('keeps rendering a %s address exactly like an active one (%s, %s)', async (status, path, phase) => {
    const yaml = await render(twoAddressDevice(path, status), phase);
    expect(yaml).toContain('10.0.0.5/24');
    expect(yaml).toContain('10.0.0.6/24');
    expect(yaml).toBe(await render(twoAddressDevice(path, IpStatus.ACTIVE), phase));
  });

  it.each(pathsAndPhases(['flat']))(
    'falls back to the DHCP wildcard when the only address is deprecated (%s, %s)',
    async (path, phase) => {
      const fix: Fixture = {
        ...PATHS[path],
        interfaces: [{ name: 'eth0', ips: [{ address: '10.0.0.6/24', status: IpStatus.DEPRECATED }] }],
        prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1' }],
      };

      const yaml = await expectRendersAsIfUnassigned(fix, phase);
      expect(load(yaml)).toHaveProperty(['network', 'ethernets', 'all-interfaces'], {
        match: { name: '*' },
        dhcp4: true,
        optional: true,
      });
    },
  );

  describe('in-hub renderer in a VPC zone', () => {
    it.each(VPC_PATHS)(
      'turns a NIC whose only address is deprecated into a boot-blocking DHCP NIC (%s)',
      async (path) => {
        const fix: Fixture = {
          ...PATHS[path],
          interfaces: [
            { name: 'eno1', ips: [{ address: '10.0.0.6/24', status: IpStatus.DEPRECATED }] },
            { name: 'eno2', ips: [{ address: '10.1.0.5/24', status: IpStatus.ACTIVE }] },
          ],
          prefixes: [
            { cidr: '10.0.0.0/24', gateway: '10.0.0.1' },
            { cidr: '10.1.0.0/24', gateway: '10.1.0.1' },
          ],
        };

        const doc = load(await expectRendersAsIfUnassigned(fix, 'deploy'));
        expect(doc).toHaveProperty(['network', 'ethernets', 'eno1', 'dhcp4'], true);
        expect(doc).toHaveProperty(['network', 'ethernets', 'eno1', 'optional'], false);

        const before = await renderParsed(preChange(fix), 'deploy');
        expect(before).toHaveProperty(['network', 'ethernets', 'eno1', 'addresses'], ['10.0.0.6/24']);
      },
    );

    it.each(VPC_PATHS)(
      'lets a live north-south member whose only address is deprecated DHCP instead of staying down (%s)',
      async (path) => {
        const fix: Fixture = {
          ...PATHS[path],
          interfaces: [
            { name: 'eno1', tags: ['north-south'], ips: [{ address: '10.0.0.5/24', status: IpStatus.ACTIVE }] },
            { name: 'eno2', tags: ['north-south'], ips: [{ address: '10.0.0.6/24', status: IpStatus.DEPRECATED }] },
            {
              name: 'eno3',
              tags: ['in-band-management'],
              ips: [{ address: '10.1.0.5/24', status: IpStatus.ACTIVE }],
            },
          ],
          prefixes: [
            { cidr: '10.0.0.0/24', bond: LACP },
            { cidr: '10.1.0.0/24', gateway: '10.1.0.1' },
          ],
        };

        const doc = load(await expectRendersAsIfUnassigned(fix, 'live'));
        expect(doc).toHaveProperty(['network', 'ethernets', 'eno2', 'dhcp4'], true);
        expect(doc).toHaveProperty(['network', 'ethernets', 'eno2', 'optional'], false);

        const before = await renderParsed(preChange(fix), 'live');
        expect(before).toHaveProperty(['network', 'ethernets', 'eno2', 'dhcp4'], false);
      },
    );

    it.each(VPC_PATHS)('drops the deploy north-south bond when its anchor address is deprecated (%s)', async (path) => {
      const fix: Fixture = {
        ...PATHS[path],
        lifecycle: ServerLifecycleStatus.PROVISIONED,
        interfaces: [
          { name: 'eno1', tags: ['north-south'], ips: [{ address: '10.0.0.6/24', status: IpStatus.DEPRECATED }] },
          { name: 'eno2', tags: ['north-south'] },
          { name: 'eno3', ips: [{ address: '10.1.0.5/24', status: IpStatus.ACTIVE }] },
        ],
        prefixes: [
          { cidr: '10.0.0.0/24', bond: LACP },
          { cidr: '10.1.0.0/24', gateway: '10.1.0.1' },
        ],
      };

      const doc = load(await expectRendersAsIfUnassigned(fix, 'deploy'));
      expect(doc).not.toHaveProperty(['network', 'bonds']);
      expect(doc).toHaveProperty(['network', 'ethernets', 'eno1', 'dhcp4'], true);
      expect(doc).toHaveProperty(['network', 'ethernets', 'eno2', 'dhcp4'], true);

      const before = await renderParsed(preChange(fix), 'deploy');
      expect(before).toHaveProperty(['network', 'bonds', 'bond0', 'interfaces'], ['eno1', 'eno2']);
    });
  });
});
