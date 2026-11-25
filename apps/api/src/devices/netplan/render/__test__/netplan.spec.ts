import {
  DeviceRole,
  InterfaceType,
  ServerLifecycleStatus,
  TagObjectType,
  ZoneEastWestNetworkType,
  ZoneNetworkType,
} from '@repo/database';
import { describe, expect, it } from 'vitest';
import type { DeviceContext } from '../../../device-context/device-context.types';
import { planNetplan } from '../netplan';

interface IfaceFixture {
  name: string;
  mac?: string | null;
  ips?: string[];
  type?: InterfaceType | null;
  enabled?: boolean;
  connected?: boolean;
  cabled?: boolean;
  lagId?: string;
  tags?: string[];
  mtu?: number;
}

interface PrefixFixture {
  cidr: string;
  gateway?: string;
  priority?: number;
  role?: string;
  vid?: number;
  tagServers?: boolean;
  tagBridges?: boolean;
  bond?: Record<string, unknown>;
}

function ctx(opts: {
  role?: DeviceRole;
  zone?: ZoneNetworkType;
  eastWest?: ZoneEastWestNetworkType;
  lifecycle?: ServerLifecycleStatus;
  resolvers?: string[];
  interfaces: IfaceFixture[];
  prefixes: PrefixFixture[];
  l3Routes?: Array<{ prefix: string; to: string; via: string }>;
}): DeviceContext {
  const prefixes = opts.prefixes.map((p, index) => ({
    id: `p${index}`,
    prefix: p.cidr,
    vrfId: null,
    vlan: p.vid
      ? {
          id: `vlan-${p.vid}`,
          vid: p.vid,
          name: `vlan${p.vid}`,
          tagServers: p.tagServers ?? true,
          tagBridges: p.tagBridges ?? true,
        }
      : null,
    bondParameters: p.bond ?? null,
    prefixRole: p.role ? { slug: p.role } : null,
    gateways: p.gateway
      ? [{ vrfId: null, routingPriority: p.priority ?? null, gatewayIp: { address: `${p.gateway}/24` } }]
      : [],
  }));
  const interfaces = opts.interfaces.map((iface, index) => ({
    id: `if${index}`,
    name: iface.name,
    type: iface.type === undefined ? InterfaceType.ETHERNET_25G : iface.type,
    enabled: iface.enabled ?? true,
    markConnected: iface.connected ?? true,
    macAddress: iface.mac === undefined ? `aa:bb:cc:00:00:${String(index).padStart(2, '0')}` : iface.mac,
    mtu: iface.mtu ?? null,
    lagId: iface.lagId ?? null,
    parent: null,
    ipAddresses: (iface.ips ?? []).map((address) => ({ address, vrfId: null })),
  }));
  return {
    device: {
      id: 'device-1',
      name: 'device-1',
      role: opts.role ?? DeviceRole.Server,
      zone: {
        networkType: opts.zone ?? ZoneNetworkType.FLAT,
        eastWestNetworkType: opts.eastWest ?? null,
        dnsUpstreamResolvers: opts.resolvers ?? [],
      },
      server: { lifecycleStatus: opts.lifecycle ?? ServerLifecycleStatus.PROVISIONED },
      interfaces,
    },
    ipam: {
      prefixes,
      vrfPrefixes: [],
      l3RouteIps: (opts.l3Routes ?? []).map((route, index) => ({
        id: `l3-${index}`,
        address: route.via,
        routingPrefix: route.to,
        containingPrefixId: prefixes.find((p) => p.prefix === route.prefix)!.id,
      })),
    },
    tagAssignments: opts.interfaces.flatMap((iface, index) =>
      (iface.tags ?? []).map((slug) => ({
        objectType: TagObjectType.INTERFACE,
        objectId: `if${index}`,
        tag: { slug },
      })),
    ),
    cabledInterfaceIds: opts.interfaces.flatMap((iface, index) => (iface.cabled ? [`if${index}`] : [])),
    prefixByIpId: {},
  } as unknown as DeviceContext;
}

const LACP = { mode: '802.3ad' };

describe('planNetplan', () => {
  describe('interfaces without an address', () => {
    it('lets a zone controller DHCP enabled ones without blocking boot, and renders disabled ones not at all', () => {
      const facts = {
        interfaces: [{ name: 'eno1', ips: ['10.0.0.5/24'] }, { name: 'eno2' }, { name: 'eno3', enabled: false }],
        prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1' }],
      };
      const zctrl = planNetplan(ctx({ ...facts, role: DeviceRole.Bridge }), 'deploy').ethernets;

      expect(zctrl['eno2']).toEqual({ match: { macaddress: 'aa:bb:cc:00:00:01' }, dhcp4: true, optional: true });
      expect(zctrl).not.toHaveProperty('eno3');
    });

    it('brings a server NIC up unaddressed outside VPC zones, waiting only on enabled, connected ones', () => {
      const ethernets = planNetplan(
        ctx({
          interfaces: [
            { name: 'eno1', ips: ['10.0.0.5/24'] },
            { name: 'eno2' },
            { name: 'eno3', connected: false },
            { name: 'eno4', enabled: false },
          ],
          prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1' }],
        }),
        'deploy',
      ).ethernets;

      expect(ethernets['eno2']).toEqual({ match: { macaddress: 'aa:bb:cc:00:00:01' }, dhcp4: false, optional: false });
      expect(ethernets['eno3']).toEqual({ match: { macaddress: 'aa:bb:cc:00:00:02' }, dhcp4: false, optional: true });
      expect(ethernets['eno4']).toEqual({ match: { macaddress: 'aa:bb:cc:00:00:03' }, dhcp4: false, optional: true });
    });

    it('DHCPs an enabled server NIC with no address in a VPC zone, at its MTU', () => {
      const ethernets = planNetplan(
        ctx({
          zone: ZoneNetworkType.VPC,
          interfaces: [
            { name: 'eno1', ips: ['10.0.0.5/24'] },
            { name: 'eno2', mtu: 9000, connected: false },
            { name: 'eno3', enabled: false },
          ],
          prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1' }],
        }),
        'deploy',
      ).ethernets;

      expect(ethernets['eno2']).toEqual({
        match: { macaddress: 'aa:bb:cc:00:00:01' },
        dhcp4: true,
        mtu: 9000,
        optional: false,
      });
      expect(ethernets['eno3']).toEqual({ match: { macaddress: 'aa:bb:cc:00:00:02' }, dhcp4: false, optional: true });
    });

    it('ranks zone-controller default routes by gateway priority and prefix role alone, so primary links win', () => {
      const plan = planNetplan(
        ctx({
          role: DeviceRole.Bridge,
          zone: ZoneNetworkType.VPC,
          interfaces: [
            { name: 'eno1', ips: ['10.2.0.2/16'], tags: ['in-band-management'] },
            { name: 'eno2', ips: ['10.3.0.2/24'] },
            { name: 'eno3', ips: ['10.4.0.2/24'] },
          ],
          prefixes: [
            { cidr: '10.2.0.0/16', gateway: '10.2.0.1', role: 'primary' },
            { cidr: '10.3.0.0/24', gateway: '10.3.0.1', role: 'secondary' },
            { cidr: '10.4.0.0/24', gateway: '10.4.0.1', priority: 42 },
          ],
        }),
        'deploy',
      );
      const metricOf = (name: string) =>
        plan.ethernets[name]!.routes?.find((route) => route.to === '0.0.0.0/0')?.metric;

      expect([metricOf('eno1'), metricOf('eno2'), metricOf('eno3')]).toEqual([100, 601, 42]);
    });

    it('renders a zone controller the same in every phase, since a zone controller has one netplan', () => {
      const facts = {
        role: DeviceRole.Bridge,
        zone: ZoneNetworkType.VPC,
        interfaces: [{ name: 'eno1', ips: ['10.2.0.2/16'], tags: ['in-band-management', 'north-south'] }],
        prefixes: [{ cidr: '10.2.0.0/16', gateway: '10.2.0.1' }],
      };

      expect(planNetplan(ctx(facts), 'live')).toEqual(planNetplan(ctx(facts), 'deploy'));
    });

    it('still renders one that a VLAN links to, so the VLAN has a parent', () => {
      const plan = planNetplan(
        ctx({ interfaces: [{ name: 'eno1', ips: ['10.0.5.10/24'] }], prefixes: [{ cidr: '10.0.5.0/24', vid: 100 }] }),
        'deploy',
      );

      // on a FLAT server carrying VLANs, boot never waits on a VLAN parent
      expect(plan.ethernets['eno1']).toEqual({
        match: { macaddress: 'aa:bb:cc:00:00:00' },
        dhcp4: false,
        optional: true,
      });
      expect(plan.vlans?.['eno1.100']).toMatchObject({ id: 100, link: 'eno1', addresses: ['10.0.5.10/24'] });
    });

    it('lets a FLAT server carrying VLANs DHCP its unused NICs, leaving out disabled, uncabled ones', () => {
      const ethernets = planNetplan(
        ctx({
          interfaces: [
            { name: 'eno1', ips: ['10.0.5.10/24'] },
            { name: 'eno2', connected: false },
            { name: 'eno3', enabled: false },
            { name: 'eno4', enabled: false, cabled: true },
          ],
          prefixes: [{ cidr: '10.0.5.0/24', vid: 100 }],
        }),
        'deploy',
      ).ethernets;

      expect(ethernets['eno2']).toEqual({ match: { macaddress: 'aa:bb:cc:00:00:01' }, dhcp4: true, optional: true });
      expect(ethernets).not.toHaveProperty('eno3');
      expect(ethernets['eno4']).toEqual({ match: { macaddress: 'aa:bb:cc:00:00:03' }, dhcp4: true, optional: true });
    });

    it('falls back to wildcard DHCP when nothing is addressed', () => {
      expect(planNetplan(ctx({ interfaces: [{ name: 'eno1' }], prefixes: [] }), 'live').ethernets).toEqual({
        'all-interfaces': { match: { name: '*' }, dhcp4: true, optional: true },
      });
    });

    it('skips an interface with no known MAC, since nothing could match it on the host', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [
            { name: 'eth9', mac: null, ips: ['10.0.0.5/24'] },
            { name: 'eno1', ips: ['10.0.1.5/24'] },
          ],
          prefixes: [{ cidr: '10.0.0.0/24' }, { cidr: '10.0.1.0/24' }],
        }),
        'deploy',
      );

      expect(Object.keys(plan.ethernets)).toEqual(['eno1']);
    });
  });

  describe('nothing addressed', () => {
    it('gives a server the wildcard DHCP block', () => {
      const plan = planNetplan(ctx({ interfaces: [{ name: 'eno1' }, { name: 'eno2' }], prefixes: [] }), 'deploy');

      expect(plan.ethernets).toHaveProperty('all-interfaces');
    });

    it('DHCPs each enabled zone-controller NIC by MAC without blocking boot, and leaves disabled ones out', () => {
      const plan = planNetplan(
        ctx({
          role: DeviceRole.Bridge,
          interfaces: [{ name: 'eno1' }, { name: 'eno2' }, { name: 'eno3', enabled: false }],
          prefixes: [],
        }),
        'deploy',
      );

      expect(plan.ethernets).toEqual({
        eno1: { match: { macaddress: 'aa:bb:cc:00:00:00' }, dhcp4: true, optional: true },
        eno2: { match: { macaddress: 'aa:bb:cc:00:00:01' }, dhcp4: true, optional: true },
      });
    });

    it('falls back to the wildcard on a zone controller with no enabled NIC', () => {
      const plan = planNetplan(
        ctx({ role: DeviceRole.Bridge, interfaces: [{ name: 'eno1', enabled: false }], prefixes: [] }),
        'deploy',
      );

      expect(plan.ethernets).toHaveProperty('all-interfaces');
    });
  });

  describe('routes and nameservers', () => {
    it('numbers NIC default routes in case-insensitive name order, so eno12409np1 comes before eno8303', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [
            { name: 'eno8303', ips: ['172.16.21.110/22'] },
            { name: 'eno12409np1', ips: ['172.16.21.111/22'] },
          ],
          prefixes: [{ cidr: '172.16.20.0/22', gateway: '172.16.20.1', role: 'primary' }],
        }),
        'deploy',
      );

      expect(plan.ethernets['eno12409np1'].routes).toEqual([{ to: '0.0.0.0/0', via: '172.16.20.1', metric: 100 }]);
      expect(plan.ethernets['eno8303'].routes).toEqual([{ to: '0.0.0.0/0', via: '172.16.20.1', metric: 101 }]);
    });

    it('keeps a primary prefix ahead of a secondary one even when the secondary interface sorts first', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [
            { name: 'eno1', ips: ['10.1.0.5/24'] },
            { name: 'eno2', ips: ['10.2.0.5/24'] },
          ],
          prefixes: [
            { cidr: '10.1.0.0/24', gateway: '10.1.0.1', role: 'secondary' },
            { cidr: '10.2.0.0/24', gateway: '10.2.0.1', role: 'primary' },
          ],
        }),
        'deploy',
      );

      const metricOf = (name: string) => plan.ethernets[name]!.routes![0]!.metric!;
      expect(metricOf('eno2')).toBeLessThan(metricOf('eno1'));
    });

    it('lets a gateway routing priority override the counter', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [{ name: 'eno1', ips: ['10.0.0.5/24'] }],
          prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1', priority: 42, role: 'primary' }],
        }),
        'deploy',
      );

      expect(plan.ethernets['eno1']!.routes).toEqual([{ to: '0.0.0.0/0', via: '10.0.0.1', metric: 42 }]);
    });

    it('drops the default route when the host is its own gateway', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [{ name: 'eno1', ips: ['10.0.0.1/24'] }],
          prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1' }],
        }),
        'deploy',
      );

      expect(plan.ethernets['eno1']).not.toHaveProperty('routes');
    });

    it('drops the default route via its own gateway address for a second address on the same NIC', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [{ name: 'ens1f1np1', ips: ['172.21.0.1/24', '172.21.0.10/24'] }],
          prefixes: [{ cidr: '172.21.0.0/24', gateway: '172.21.0.1' }],
        }),
        'deploy',
      );

      expect(plan.ethernets['ens1f1np1']!.addresses).toEqual(['172.21.0.1/24', '172.21.0.10/24']);
      expect(plan.ethernets['ens1f1np1']).not.toHaveProperty('routes');
    });

    it('drops the default route via a gateway address the device holds on another NIC', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [
            { name: 'eno1', ips: ['10.0.0.1/24'] },
            { name: 'eno2', ips: ['10.0.0.5/24'] },
          ],
          prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1' }],
        }),
        'deploy',
      );

      expect(plan.ethernets['eno1']).not.toHaveProperty('routes');
      expect(plan.ethernets['eno2']).not.toHaveProperty('routes');
    });

    it('only gives nameservers to blocks with a gateway, preferring the zone resolvers', () => {
      const plan = planNetplan(
        ctx({
          resolvers: ['10.9.9.9'],
          interfaces: [
            { name: 'eno1', ips: ['10.1.0.5/24'] },
            { name: 'eno2', ips: ['10.2.0.5/24'] },
          ],
          prefixes: [{ cidr: '10.1.0.0/24', gateway: '10.1.0.1' }, { cidr: '10.2.0.0/24' }],
        }),
        'deploy',
      );

      expect(plan.ethernets['eno1']!.nameservers).toEqual({ addresses: ['10.9.9.9'] });
      expect(plan.ethernets['eno2']).not.toHaveProperty('nameservers');
    });

    it('falls back to public resolvers when the zone has none', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [{ name: 'eno1', ips: ['10.0.0.5/24'] }],
          prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1' }],
        }),
        'deploy',
      );

      expect(plan.ethernets['eno1']!.nameservers).toEqual({ addresses: ['1.1.1.1', '8.8.8.8'] });
    });

    it('adds l3-route sibling routes only on zone controllers', () => {
      const facts = {
        interfaces: [{ name: 'eth0', ips: ['172.31.91.137/24'] }],
        prefixes: [{ cidr: '172.31.91.0/24', gateway: '172.31.91.1' }],
        l3Routes: [{ prefix: '172.31.91.0/24', to: '172.29.248.0/27', via: '172.31.91.9' }],
      };
      const l3 = { to: '172.29.248.0/27', via: '172.31.91.9', metric: 200 };

      expect(
        planNetplan(ctx({ ...facts, role: DeviceRole.Bridge }), 'deploy').ethernets['eth0']!.routes,
      ).toContainEqual(l3);
      expect(planNetplan(ctx(facts), 'deploy').ethernets['eth0']!.routes).not.toContainEqual(l3);
    });
  });

  describe('VLANs', () => {
    it('tags a VLAN only for the roles whose switch ports trunk it, keeping it on the parent for the other', () => {
      const facts = {
        interfaces: [{ name: 'ens18', ips: ['10.10.10.111/24'] }],
        prefixes: [{ cidr: '10.10.10.0/24', vid: 10, gateway: '10.10.10.254', tagServers: false, tagBridges: true }],
      };
      const server = planNetplan(ctx(facts), 'deploy');
      const zctrl = planNetplan(ctx({ ...facts, role: DeviceRole.Bridge }), 'deploy');

      expect(server.ethernets['ens18']).toMatchObject({
        addresses: ['10.10.10.111/24'],
        routes: [expect.objectContaining({ to: '0.0.0.0/0', via: '10.10.10.254' })],
      });
      expect(server.vlans).toBeUndefined();
      expect(zctrl.vlans?.['ens18.10']).toMatchObject({ id: 10, link: 'ens18', addresses: ['10.10.10.111/24'] });
    });
  });

  describe('default routes through more than one gateway', () => {
    const twoVlanZctrl = (zone?: ZoneNetworkType) =>
      planNetplan(
        ctx({
          role: DeviceRole.Bridge,
          zone,
          interfaces: [
            { name: 'eno2', ips: ['10.100.28.2/22'] },
            { name: 'eno8', ips: ['10.100.24.2/22'] },
          ],
          prefixes: [
            { cidr: '10.100.28.0/22', vid: 201, gateway: '10.100.28.1' },
            { cidr: '10.100.24.0/22', vid: 200, gateway: '10.100.24.1', role: 'primary', priority: 150 },
          ],
        }),
        'deploy',
      );

    // the lowest metric wins in main, so without a per-source table a reply from 10.100.28.2 leaves via 10.100.24.1
    // and the upstream drops it
    it('sends each address through its own gateway with a table per VLAN', () => {
      const plan = twoVlanZctrl();

      expect(plan.vlans?.['eno2.201']).toMatchObject({
        routes: expect.arrayContaining([
          { to: '0.0.0.0/0', via: '10.100.28.1', table: 201 },
          { to: '10.100.28.0/22', scope: 'link', table: 201 },
        ]),
        'routing-policy': [{ from: '10.100.28.2/32', table: 201 }],
      });
      expect(plan.vlans?.['eno8.200']).toMatchObject({
        routes: expect.arrayContaining([
          { to: '0.0.0.0/0', via: '10.100.24.1', table: 200 },
          { to: '10.100.24.0/22', scope: 'link', table: 200 },
        ]),
        'routing-policy': [{ from: '10.100.24.2/32', table: 200 }],
      });
    });

    const twoNicZctrl = () =>
      planNetplan(
        ctx({
          role: DeviceRole.Bridge,
          interfaces: [
            { name: 'eno1', ips: ['10.0.1.5/24'] },
            { name: 'eno2', ips: ['10.0.2.5/24'] },
          ],
          prefixes: [
            { cidr: '10.0.1.0/24', gateway: '10.0.1.1', role: 'primary' },
            { cidr: '10.0.2.0/24', gateway: '10.0.2.1' },
          ],
          l3Routes: [{ prefix: '10.0.2.0/24', to: '10.9.0.0/16', via: '10.0.2.9' }],
        }),
        'deploy',
      );

    it('carries the endpoint routes through the same gateway into its table, since the rule outranks main', () => {
      const plan = twoNicZctrl();

      expect(plan.ethernets['eno2']!.routes).toEqual(
        expect.arrayContaining([
          { to: '0.0.0.0/0', via: '10.0.2.1', table: 4096 },
          { to: '10.9.0.0/16', via: '10.0.2.9', table: 4096 },
        ]),
      );
      expect(plan.ethernets['eno1']!['routing-policy']).toEqual([{ from: '10.0.1.5/32', table: 4095 }]);
    });

    // a ruled address never consults main, so without these its traffic to the other NIC's subnet and routes leaves
    // through its own gateway instead of on-link
    it("reaches the other NIC's subnet and routes on-link from each table, declared on that NIC", () => {
      const plan = twoNicZctrl();

      expect(plan.ethernets['eno2']!.routes).toEqual(
        expect.arrayContaining([
          { to: '10.0.2.0/24', scope: 'link', table: 4095 },
          { to: '10.9.0.0/16', via: '10.0.2.9', table: 4095 },
        ]),
      );
      expect(plan.ethernets['eno1']!.routes).toContainEqual({ to: '10.0.1.0/24', scope: 'link', table: 4096 });
      expect(plan.ethernets['eno2']!.routes).not.toContainEqual(
        expect.objectContaining({ to: '0.0.0.0/0', table: 4095 }),
      );
    });

    it('leaves a single gateway reached from several NICs in main, where replies already leave by the right router', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [
            { name: 'eno1', ips: ['10.0.0.5/24'] },
            { name: 'eno2', ips: ['10.0.0.6/24'] },
          ],
          prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1' }],
        }),
        'deploy',
      );

      expect(Object.values(plan.ethernets).flatMap((nic) => nic.routes ?? [])).not.toContainEqual(
        expect.objectContaining({ table: expect.any(Number) }),
      );
    });

    it('leaves VPC zones on their metric-tuned defaults', () => {
      const plan = twoVlanZctrl(ZoneNetworkType.VPC);

      expect(Object.values(plan.vlans ?? {}).some((vlan) => vlan['routing-policy'])).toBe(false);
    });
  });

  describe('bonds', () => {
    it('bonds same-type NICs that are enabled and connected', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [
            { name: 'eno1', ips: ['10.0.0.5/24'], mtu: 9000 },
            { name: 'eno2' },
            { name: 'eno3', connected: false },
            { name: 'eno4', type: InterfaceType.ETHERNET_10G },
          ],
          prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1', bond: LACP }],
        }),
        'deploy',
      );

      expect(plan.bonds?.['bond0']).toMatchObject({
        interfaces: ['eno1', 'eno2'],
        macaddress: 'aa:bb:cc:00:00:00',
        mtu: 9000,
        addresses: ['10.0.0.5/24'],
      });
      expect(plan.ethernets['eno1']).toEqual({ match: { macaddress: 'aa:bb:cc:00:00:00' }, optional: true });
    });

    it('does not bond on malformed bondParameters, so netplan agrees with the IPAM API reading them as null', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [{ name: 'eno1', ips: ['10.0.0.5/24'] }, { name: 'eno2' }],
          prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1', bond: { mode: { nested: true } } }],
        }),
        'deploy',
      );

      expect(plan.bonds).toBeUndefined();
      expect(plan.ethernets['eno1']).toMatchObject({ addresses: ['10.0.0.5/24'] });
    });

    it.each([DeviceRole.Server, DeviceRole.Bridge])('gives a %s bond the mac of the member holding its IP', (role) => {
      const plan = planNetplan(
        ctx({
          role,
          interfaces: [{ name: 'eno1' }, { name: 'eno2', ips: ['10.0.0.5/24'] }],
          prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1', bond: LACP }],
        }),
        'deploy',
      );

      expect(plan.bonds?.['bond0']).toMatchObject({ interfaces: ['eno1', 'eno2'], macaddress: 'aa:bb:cc:00:00:01' });
    });

    it('gives a bond that only carries VLANs, and its members, dhcp4: false', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [{ name: 'eno1', ips: ['10.0.5.10/24'] }, { name: 'eno2' }],
          prefixes: [{ cidr: '10.0.5.0/24', gateway: '10.0.5.1', vid: 122, bond: LACP }],
        }),
        'deploy',
      );

      expect(plan.bonds?.['bond0']).toMatchObject({ interfaces: ['eno1', 'eno2'], dhcp4: false });
      expect(plan.bonds?.['bond0']).not.toHaveProperty('addresses');
      expect(plan.ethernets['eno1']).toEqual({
        match: { macaddress: 'aa:bb:cc:00:00:00' },
        dhcp4: false,
        optional: true,
      });
      expect(plan.vlans?.['bond0.122']).toMatchObject({ link: 'bond0', dhcp4: false, addresses: ['10.0.5.10/24'] });
    });

    it('ranks a non-primary default route 50 behind on VPC servers and 500 behind everywhere else', () => {
      const facts = (zone?: ZoneNetworkType, role?: DeviceRole) =>
        ctx({
          ...(zone ? { zone } : {}),
          ...(role ? { role } : {}),
          interfaces: [
            { name: 'eno1', ips: ['10.0.0.5/24'] },
            { name: 'eno2', ips: ['10.0.1.5/24'] },
          ],
          prefixes: [
            { cidr: '10.0.0.0/24', gateway: '10.0.0.1', role: 'management' },
            { cidr: '10.0.1.0/24', gateway: '10.0.1.1', role: 'primary' },
          ],
        });
      const metrics = (plan: ReturnType<typeof planNetplan>) => [
        plan.ethernets['eno1']!.routes![0]!.metric,
        plan.ethernets['eno2']!.routes![0]!.metric,
      ];

      // management sorts first, but the primary network still wins the default route
      expect(metrics(planNetplan(facts(ZoneNetworkType.VPC), 'deploy'))).toEqual([150, 101]);
      expect(metrics(planNetplan(facts(), 'deploy'))).toEqual([600, 101]);
      expect(metrics(planNetplan(facts(ZoneNetworkType.VPC, DeviceRole.Bridge), 'deploy'))).toEqual([600, 101]);
    });

    it("gives a bond's default route the lower metric when a NIC also has one", () => {
      const plan = planNetplan(
        ctx({
          interfaces: [
            { name: 'eno1', type: InterfaceType.ETHERNET_1G, ips: ['10.0.1.5/24'] },
            { name: 'ens1', ips: ['10.0.0.5/24'] },
            { name: 'ens2' },
          ],
          prefixes: [
            { cidr: '10.0.0.0/24', gateway: '10.0.0.1', role: 'primary', bond: LACP },
            { cidr: '10.0.1.0/24', gateway: '10.0.1.1', role: 'primary' },
          ],
        }),
        'deploy',
      );

      expect(plan.bonds?.['bond0']!.routes?.[0]).toEqual({ to: '0.0.0.0/0', via: '10.0.0.1', metric: 100 });
      expect(plan.ethernets['eno1']!.routes?.[0]).toEqual({ to: '0.0.0.0/0', via: '10.0.1.1', metric: 101 });
    });

    it('never bonds a single interface', () => {
      const plan = planNetplan(
        ctx({
          role: DeviceRole.Bridge,
          interfaces: [{ name: 'eth1', ips: ['10.102.18.4/24'] }],
          prefixes: [{ cidr: '10.102.18.0/24', gateway: '10.102.18.1', bond: LACP }],
        }),
        'deploy',
      );

      expect(plan.bonds).toBeUndefined();
      expect(plan.ethernets['eth1']!.addresses).toEqual(['10.102.18.4/24']);
    });

    it('lets north-south tags pick the members over interface types outside VPC zones', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [
            { name: 'ens38f0np0', type: null, tags: ['north-south'] },
            { name: 'ens96f0np0', type: InterfaceType.ETHERNET_100G, ips: ['10.0.0.5/24'], tags: ['north-south'] },
            { name: 'ens96f1np1', type: InterfaceType.ETHERNET_100G },
          ],
          prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1', bond: LACP }],
        }),
        'deploy',
      );

      expect(plan.bonds?.['bond0']!.interfaces).toEqual(['ens38f0np0', 'ens96f0np0']);
    });

    it('bonds LAG members together', () => {
      const plan = planNetplan(
        ctx({
          interfaces: [
            { name: 'eno1', ips: ['10.0.0.5/24'], lagId: 'lag-1' },
            { name: 'ens1', type: InterfaceType.ETHERNET_10G, lagId: 'lag-1', connected: false },
          ],
          prefixes: [{ cidr: '10.0.0.0/24', bond: LACP }],
        }),
        'deploy',
      );

      expect(plan.bonds?.['bond0']!.interfaces).toEqual(['eno1', 'ens1']);
    });
  });

  describe('VPC tag semantics', () => {
    const northSouth = {
      interfaces: [
        { name: 'eno1', ips: ['10.0.0.5/24'], tags: ['north-south'] },
        { name: 'eno2', tags: ['north-south'] },
      ],
      prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1', bond: LACP }],
    };

    it('leaves VPC north-south uplinks unbonded in the live OS: the one holding the IP stays down, the rest DHCP', () => {
      const live = planNetplan(ctx({ ...northSouth, zone: ZoneNetworkType.VPC }), 'live');

      expect(live.bonds).toBeUndefined();
      expect(live.ethernets).toEqual({
        eno1: { match: { macaddress: 'aa:bb:cc:00:00:00' }, dhcp4: false, optional: false },
        eno2: { match: { macaddress: 'aa:bb:cc:00:00:01' }, dhcp4: true, optional: false },
      });
      expect(planNetplan(ctx(northSouth), 'live').bonds?.['bond0']!.addresses).toEqual(['10.0.0.5/24']);
    });

    it('DHCPs every live north-south uplink without an IP, at its MTU, however many there are', () => {
      const live = planNetplan(
        ctx({
          zone: ZoneNetworkType.VPC,
          interfaces: [
            { name: 'eth9', ips: ['10.0.0.5/24'], tags: ['north-south'], mtu: 9216, connected: false },
            { name: 'eth10', tags: ['north-south'], mtu: 9216 },
            { name: 'eth13', tags: ['north-south'], mtu: 9216 },
            { name: 'eth14', tags: ['north-south'], mtu: 9216 },
          ],
          prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1', bond: LACP }],
        }),
        'live',
      );

      expect(live.ethernets['eth9']).toEqual({
        match: { macaddress: 'aa:bb:cc:00:00:00' },
        dhcp4: false,
        optional: true,
      });
      for (const [name, mac] of [
        ['eth10', 'aa:bb:cc:00:00:01'],
        ['eth13', 'aa:bb:cc:00:00:02'],
        ['eth14', 'aa:bb:cc:00:00:03'],
      ]) {
        expect(live.ethernets[name!]).toEqual({ match: { macaddress: mac }, dhcp4: true, mtu: 9216, optional: false });
      }
    });

    it('leaves VPC north-south uplinks out of the live OS entirely when they would not bond', () => {
      const unbondable = { ...northSouth, prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1' }] };

      expect(planNetplan(ctx({ ...unbondable, zone: ZoneNetworkType.VPC }), 'live').ethernets).toHaveProperty(
        'all-interfaces',
      );
    });

    it('routes a VPC north-south bond at 50, or 300 while deprovisioning, in RoCE zones too', () => {
      const metric = (lifecycle: ServerLifecycleStatus, eastWest?: ZoneEastWestNetworkType) =>
        planNetplan(ctx({ ...northSouth, zone: ZoneNetworkType.VPC, lifecycle, eastWest }), 'deploy').bonds?.['bond0']!
          .routes?.[0]?.metric;

      expect(metric(ServerLifecycleStatus.PROVISIONED)).toBe(50);
      expect(metric(ServerLifecycleStatus.PROVISIONED, ZoneEastWestNetworkType.ROCE)).toBe(50);
      expect(metric(ServerLifecycleStatus.DEPROVISIONING)).toBe(300);
    });

    it('adds the 10.0.0.0/8 fallback route only to in-band interfaces of VPC servers, never zone controllers', () => {
      const facts = {
        interfaces: [
          { name: 'eno1', ips: ['10.9.0.70/30'], tags: ['in-band-management'] },
          { name: 'eno2', ips: ['10.9.1.70/30'] },
        ],
        prefixes: [
          { cidr: '10.9.0.68/30', gateway: '10.9.0.69' },
          { cidr: '10.9.1.68/30', gateway: '10.9.1.69' },
        ],
      };
      const fallback = (via: string) => ({ to: '10.0.0.0/8', via, metric: 100 });
      const vpc = planNetplan(ctx({ ...facts, zone: ZoneNetworkType.VPC }), 'deploy').ethernets;

      expect(vpc['eno1']!.routes).toContainEqual(fallback('10.9.0.69'));
      expect(vpc['eno2']!.routes).not.toContainEqual(fallback('10.9.1.69'));
      expect(planNetplan(ctx(facts), 'deploy').ethernets['eno1']!.routes).not.toContainEqual(fallback('10.9.0.69'));
      expect(
        planNetplan(ctx({ ...facts, zone: ZoneNetworkType.VPC, role: DeviceRole.Bridge }), 'deploy').ethernets['eno1']!
          .routes,
      ).not.toContainEqual(fallback('10.9.0.69'));
    });

    it('routes 10.0.0.0/12 through the zone-controller network on bridge-primary interfaces, which VPC zone controllers need', () => {
      const plan = planNetplan(
        ctx({
          zone: ZoneNetworkType.VPC,
          interfaces: [{ name: 'eno1', ips: ['10.2.0.2/16'], tags: ['bridge-primary'] }],
          prefixes: [{ cidr: '10.2.0.0/16', gateway: '10.2.0.1' }],
        }),
        'deploy',
      );

      expect(plan.ethernets['eno1']!.routes).toContainEqual({ to: '10.0.0.0/12', via: '10.2.0.1' });
    });

    it('renders RoCE east-west links with their raw /31s, and treats a north-south+east-west tag as north-south', () => {
      const plan = planNetplan(
        ctx({
          zone: ZoneNetworkType.VPC,
          eastWest: ZoneEastWestNetworkType.ROCE,
          interfaces: [
            { name: 'ens1', ips: ['10.14.0.1/31'], tags: ['east-west'], cabled: true, mtu: 9000 },
            { name: 'ens2', ips: ['10.0.0.5/24'], tags: ['east-west', 'north-south'] },
            { name: 'ens3', ips: ['10.14.0.3/31'], tags: ['east-west'] },
          ],
          prefixes: [{ cidr: '10.0.0.0/24', gateway: '10.0.0.1' }],
        }),
        'deploy',
      );

      expect(plan.ethernets['ens1']).toEqual({
        match: { macaddress: 'aa:bb:cc:00:00:00' },
        dhcp4: false,
        mtu: 9000,
        addresses: ['10.14.0.1/31'],
      });
      // an uncabled east-west link is left out entirely
      expect(plan.ethernets).not.toHaveProperty('ens3');
      expect(plan.ethernets['ens2']!.addresses).toEqual(['10.0.0.5/24']);
    });

    it('leaves RoCE east-west links out of the live render, since the discovery OS never runs the fabric', () => {
      const facts = {
        zone: ZoneNetworkType.VPC,
        eastWest: ZoneEastWestNetworkType.ROCE,
        interfaces: [{ name: 'ens1', ips: ['10.14.0.1/31'], tags: ['east-west'], cabled: true, mtu: 9000 }],
        prefixes: [{ cidr: '10.14.0.0/17' }],
      };

      expect(planNetplan(ctx(facts), 'live').ethernets).not.toHaveProperty('ens1');
      expect(planNetplan(ctx(facts), 'deploy').ethernets['ens1']!.addresses).toEqual(['10.14.0.1/31']);
    });
  });
});
