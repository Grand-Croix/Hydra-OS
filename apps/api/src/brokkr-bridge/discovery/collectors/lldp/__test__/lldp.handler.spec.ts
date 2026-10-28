import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeCollectorContext } from '../../__test__/collector-test-helpers';
import { LldpHandler } from '../lldp.handler';

const fixture = (name: string) =>
  JSON.parse(readFileSync(resolve(__dirname, '../../../__fixtures__/lldp', `${name}.json`), 'utf8'));

describe('LldpHandler', () => {
  const handler = new LldpHandler();

  it('parses array form (many neighbors) and extracts chassis name + port id + mgmt ip', async () => {
    const parsed = handler.schema.parse(fixture('happy'));
    const mutation = await handler.handle(parsed);
    const ifaces = mutation.upserts!.interfaces!;
    expect(ifaces).toHaveLength(2);
    expect(ifaces[0]).toEqual({
      name: 'ens11f0np0',
      lldpNeighborName: 'JP01-1-P1-TAN-LEAF-1',
      lldpNeighborDescr: 'Cumulus Linux version 5.12.0 running on Nvidia SN5600',
      lldpNeighborMgmtIp: '10.0.0.253',
      lldpNeighborPort: 'swp9s3',
    });
  });

  it('parses single form (one neighbor as a bare object)', async () => {
    const parsed = handler.schema.parse(fixture('single'));
    const mutation = await handler.handle(parsed);
    const ifaces = mutation.upserts!.interfaces!;
    expect(ifaces).toHaveLength(1);
    expect(ifaces[0]).toMatchObject({
      name: 'enp129s0f0',
      lldpNeighborName: 'switch-01',
      lldpNeighborMgmtIp: '10.0.0.1',
      lldpNeighborPort: 'Ethernet1',
    });
  });

  it('resolves an altname to the kernel name ip_a reports, so it lands on the row the other collectors write', async () => {
    const parsed = handler.schema.parse({
      lldp: { interface: { enp0s2: { chassis: { 'sw-1': { descr: 'leaf' } }, port: { id: { value: 'swp1' } } } } },
    });
    const ctx = makeCollectorContext({ ip_a: [{ ifname: 'ens2', altnames: ['enp0s2'] }] });

    const mutation = await handler.handle(parsed, ctx);

    expect(mutation.upserts?.interfaces).toEqual([
      expect.objectContaining({ name: 'ens2', lldpNeighborName: 'sw-1', lldpNeighborPort: 'swp1' }),
    ]);
  });

  it('keeps the reported name when ip_a knows no altname for it', async () => {
    const parsed = handler.schema.parse({ lldp: { interface: { eth0: { chassis: { 'sw-1': {} } } } } });
    const ctx = makeCollectorContext({ ip_a: [{ ifname: 'eth0' }] });

    const mutation = await handler.handle(parsed, ctx);

    expect(mutation.upserts?.interfaces?.[0]?.name).toBe('eth0');
  });

  it('returns empty mutation when no LLDP neighbors', async () => {
    const parsed = handler.schema.parse({ lldp: {} });
    const mutation = await handler.handle(parsed);
    expect(mutation).toEqual({});
  });
});
