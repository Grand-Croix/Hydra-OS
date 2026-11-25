import { EgressType } from '@repo/database';
import { describe, expect, it } from 'vitest';
import { makeCollectorContext } from '../../collectors/__test__/collector-test-helpers';
import type { CollectorContext } from '../../collectors/collector.types';
import { EgressTypeComposer } from '../egress-type.composer';

const localIp = (ip: string) => [{ ifname: 'eno1', addr_info: [{ family: 'inet', local: ip, scope: 'global' }] }];

const makeCtx = (rawBundle: CollectorContext['rawBundle'], egressType: EgressType | null = null): CollectorContext => {
  const ctx = makeCollectorContext(rawBundle);
  return { ...ctx, device: { ...ctx.device, egressType } };
};

describe('EgressTypeComposer', () => {
  const composer = new EgressTypeComposer();

  it('classifies Public when the egress IP is on a local interface', async () => {
    const mutation = await composer.compose(
      makeCtx({ public_ip: { ipv4: '198.51.100.42' }, ip_a: localIp('198.51.100.42') }, EgressType.Private),
    );
    expect(mutation.deviceUpdate).toEqual({ egressType: EgressType.Public });
  });

  it.each([null, EgressType.NAT, EgressType.Private])(
    'never writes NAT or Private when the egress IP is not local (current %s)',
    async (current) => {
      const mutation = await composer.compose(
        makeCtx({ public_ip: { ipv4: '198.51.100.42' }, ip_a: localIp('10.0.0.5') }, current),
      );
      expect(mutation).toEqual({});
    },
  );

  it('clears a Public the observation contradicts so the zone default applies', async () => {
    const mutation = await composer.compose(
      makeCtx({ public_ip: { ipv4: '198.51.100.42' }, ip_a: localIp('10.0.0.5') }, EgressType.Public),
    );
    expect(mutation.deviceUpdate).toEqual({ egressType: null });
  });

  it('returns empty mutation when public_ip has no ipv4', async () => {
    expect(await composer.compose(makeCtx({ public_ip: { ipv4: null, ipv6: null }, ip_a: [] }))).toEqual({});
  });

  it('returns empty mutation when ip_a collector missing', async () => {
    expect(await composer.compose(makeCtx({ public_ip: { ipv4: '198.51.100.42' } }))).toEqual({});
  });

  it('ignores loopback interface', async () => {
    const mutation = await composer.compose(
      makeCtx(
        {
          public_ip: { ipv4: '127.0.0.1' },
          ip_a: [
            { ifname: 'lo', link_type: 'loopback', addr_info: [{ family: 'inet', local: '127.0.0.1', scope: 'host' }] },
            ...localIp('10.0.0.5'),
          ],
        },
        EgressType.Public,
      ),
    );
    expect(mutation.deviceUpdate).toEqual({ egressType: null });
  });
});
