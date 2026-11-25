import { EgressType } from '@repo/database';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { makeCollectorContext } from '../../collectors/__test__/collector-test-helpers';
import type { CollectorContext } from '../../collectors/collector.types';
import { NetworkIpComposer } from '../network-ip.composer';

const makeCtx = (rawBundle: Record<string, unknown>): CollectorContext =>
  ({
    runId: 'run-1',
    deviceId: 'dev-1',
    device: {} as any,
    rawBundle: rawBundle as any,
    logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as any,
  }) as CollectorContext;

const route = (iface: string) => [
  { destination: '0.0.0.0', gateway: '10.0.0.1', genmask: '0.0.0.0', flags: 'UG', metric: 0, iface },
];

describe('NetworkIpComposer', () => {
  const composer = new NetworkIpComposer();

  it('returns empty mutation when ip_a is missing', async () => {
    expect(await composer.compose(makeCtx({ public_ip: { ipv4: '198.51.100.42' } }))).toEqual({});
  });

  it('writes host global addresses as interface IpAddress rows (CIDR-suffixed)', async () => {
    const ctx = makeCtx({
      ip_a: [
        { ifname: 'lo', link_type: 'loopback', addr_info: [{ family: 'inet', local: '127.0.0.1', scope: 'host' }] },
        {
          ifname: 'eno1',
          addr_info: [
            { family: 'inet', local: '10.0.0.5', scope: 'global', prefixlen: 24 },
            { family: 'inet6', local: 'fe80::1', scope: 'link', prefixlen: 64 },
          ],
        },
      ],
    });
    const mutation = await composer.compose(ctx);
    expect(mutation.upserts?.interfaces).toEqual([{ name: 'eno1', ipAddresses: ['10.0.0.5/24'] }]);
    expect(mutation.upserts?.natMappings).toBeUndefined();
  });

  it('writes no address rows for the NICs ghw_net flags virtual', async () => {
    const run = (name: string) =>
      JSON.parse(
        readFileSync(
          resolve(__dirname, '../../__test__/fixtures/21f0bdeb-ebc5-4dbd-88b1-b680463aa509/run2', `${name}.json`),
          'utf8',
        ),
      );
    const mutation = await composer.compose(makeCollectorContext({ ip_a: run('ip_a'), ghw_net: run('ghw_net') }));
    expect(mutation.upserts?.interfaces).toEqual([
      { name: 'eno8303', ipAddresses: ['10.0.99.1/22', '2001:db8::1/64'] },
    ]);
  });

  it('emits no NAT mapping when the public IP is directly on a local interface', async () => {
    const ctx = makeCtx({
      public_ip: { ipv4: '198.51.100.42' },
      ip_a: [
        { ifname: 'eno1', addr_info: [{ family: 'inet', local: '198.51.100.42', scope: 'global', prefixlen: 24 }] },
      ],
      route: route('eno1'),
    });
    const mutation = await composer.compose(ctx);
    expect(mutation.upserts?.interfaces).toEqual([{ name: 'eno1', ipAddresses: ['198.51.100.42/24'] }]);
    expect(mutation.upserts?.natMappings).toBeUndefined();
  });

  it('records a NAT mapping (public→private) when the host is behind NAT', async () => {
    const ctx = makeCtx({
      public_ip: { ipv4: '198.51.100.42' },
      ip_a: [{ ifname: 'eno1', addr_info: [{ family: 'inet', local: '10.0.0.5', scope: 'global', prefixlen: 24 }] }],
      route: route('eno1'),
    });
    const mutation = await composer.compose(ctx);
    expect(mutation.upserts?.natMappings).toEqual([{ outsideAddress: '198.51.100.42', insideAddress: '10.0.0.5' }]);
  });

  it('prefers the default-gateway NIC for the NAT inside address', async () => {
    const ctx = makeCtx({
      public_ip: { ipv4: '198.51.100.42' },
      ip_a: [
        { ifname: 'eno1', addr_info: [{ family: 'inet', local: '10.0.0.5', scope: 'global', prefixlen: 24 }] },
        { ifname: 'eno2', addr_info: [{ family: 'inet', local: '10.0.1.9', scope: 'global', prefixlen: 24 }] },
      ],
      route: route('eno2'),
    });
    const mutation = await composer.compose(ctx);
    expect(mutation.upserts?.natMappings).toEqual([{ outsideAddress: '198.51.100.42', insideAddress: '10.0.1.9' }]);
    expect(mutation.upserts?.interfaces?.map((i) => i.name).sort()).toEqual(['eno1', 'eno2']);
  });

  it('files address rows under the kernel name, never an altname', async () => {
    const ctx = makeCtx({
      public_ip: { ipv4: '198.51.100.42' },
      ip_a: [
        {
          ifname: 'ens2',
          altnames: ['enp2s0'],
          addr_info: [{ family: 'inet', local: '10.0.0.5', scope: 'global', prefixlen: 24 }],
        },
      ],
      route: route('ens2'),
    });
    const mutation = await composer.compose(ctx);
    expect(mutation.upserts?.interfaces).toEqual([{ name: 'ens2', ipAddresses: ['10.0.0.5/24'] }]);
    expect(mutation.upserts?.natMappings).toEqual([{ outsideAddress: '198.51.100.42', insideAddress: '10.0.0.5' }]);
  });

  it('keeps ethN when the only altname is a USB-IPMI name', async () => {
    const ctx = makeCtx({
      ip_a: [
        {
          ifname: 'eth0',
          altnames: ['enx0ac97ac3f1d2'],
          addr_info: [{ family: 'inet', local: '10.0.0.5', scope: 'global', prefixlen: 24 }],
        },
      ],
    });
    const mutation = await composer.compose(ctx);
    expect(mutation.upserts?.interfaces).toEqual([{ name: 'eth0', ipAddresses: ['10.0.0.5/24'] }]);
  });

  it('maps a NATed public IPv6 to the private global IPv6', async () => {
    const ctx = makeCtx({
      public_ip: { ipv6: '2001:db8:public::1' },
      ip_a: [
        { ifname: 'eno1', addr_info: [{ family: 'inet6', local: '2001:db8:priv::5', scope: 'global', prefixlen: 64 }] },
      ],
    });
    const mutation = await composer.compose(ctx);
    expect(mutation.upserts?.natMappings).toEqual([
      { outsideAddress: '2001:db8:public::1', insideAddress: '2001:db8:priv::5' },
    ]);
    expect(mutation.upserts?.natMappingsObserved).toBe(true);
  });

  describe('egress-derived NAT mapping gate', () => {
    const natBundle = {
      public_ip: { ipv4: '198.51.100.42' },
      ip_a: [{ ifname: 'eno1', addr_info: [{ family: 'inet', local: '10.0.0.5', scope: 'global', prefixlen: 24 }] }],
      route: route('eno1'),
    };
    const mapped = [{ outsideAddress: '198.51.100.42', insideAddress: '10.0.0.5' }];
    const ctxWith = (device: EgressType | null, zone: EgressType | null): CollectorContext => ({
      ...makeCollectorContext(natBundle),
      device: { ...makeCollectorContext(natBundle).device, egressType: device },
      zoneDefaultEgressType: zone,
    });

    it.each([
      ['a NAT zone', null, EgressType.NAT, mapped],
      ['a device without a zone', null, null, mapped],
      ['a NAT device in a Private zone', EgressType.NAT, EgressType.Private, mapped],
      ['a Private zone', null, EgressType.Private, undefined],
      ['a Public zone', null, EgressType.Public, undefined],
      ['a Private device in a NAT zone', EgressType.Private, EgressType.NAT, undefined],
      ['a stale Public device in a Private zone', EgressType.Public, EgressType.Private, undefined],
      ['a stale Public device in a NAT zone', EgressType.Public, EgressType.NAT, mapped],
    ])('maps the shared egress IP only when egress is NAT: %s', async (_label, device, zone, expected) => {
      const mutation = await composer.compose(ctxWith(device, zone));
      expect(mutation.upserts?.natMappings).toEqual(expected);
      expect(mutation.upserts?.natMappingsObserved).toBe(true);
    });

    it('leaves existing NAT links alone when public_ip was not collected', async () => {
      const { public_ip: _omitted, ...bundle } = natBundle;
      const mutation = await composer.compose(makeCollectorContext(bundle));
      expect(mutation.upserts?.natMappingsObserved).toBeUndefined();
    });

    it('leaves existing NAT links alone when the public_ip probe returned no address', async () => {
      const mutation = await composer.compose(
        makeCollectorContext({ ...natBundle, public_ip: { ipv4: null, ipv6: null } }),
      );
      expect(mutation.upserts?.natMappingsObserved).toBeUndefined();
    });
  });
});
