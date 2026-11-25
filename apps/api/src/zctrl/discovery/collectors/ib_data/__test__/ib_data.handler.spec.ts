import { InterfaceType, ZoneEastWestNetworkType } from '@repo/database';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CollectorContext } from '../../collector.types';
import { IbDataHandler, infinibandType } from '../ib_data.handler';

const fixture = (name: string) =>
  JSON.parse(readFileSync(resolve(__dirname, '../../../__fixtures__/ib_data', `${name}.json`), 'utf8'));

const fakeCtx: CollectorContext = {
  runId: 'run-1',
  deviceId: 'device-1',
  device: { id: 'device-1', server: null } as never,
  rawBundle: {},
  logger: { log: () => undefined, warn: () => undefined } as never,
  resolveInterfaceName: (name) => name,
  zoneEastWestNetworkType: null,
  zoneDefaultEgressType: null,
};

describe('IbDataHandler', () => {
  const handler = new IbDataHandler();

  it('emits Interface upserts with linkType mapped per port', async () => {
    const parsed = handler.schema.parse(fixture('happy'));
    const mutation = await handler.handle(parsed);
    const ifaces = mutation.upserts!.interfaces!;
    expect(ifaces).toHaveLength(2);
    expect(ifaces[0]).toMatchObject({
      name: 'mlx5_0',
      guid: 'c470:bd03:0033:649a',
      linkType: 'ETHERNET',
      maxSpeedGbps: 400,
      linkOperUp: true,
      linkPhysicalUp: true,
    });
    expect(ifaces[1].linkType).toBe('INFINIBAND');
  });

  it('accepts null max_speed_gbps', async () => {
    const parsed = handler.schema.parse([
      { mlx5_name: 'mlx5_0', guid: 'x', max_speed_gbps: null, link_type: 'Ethernet' },
    ]);
    const mutation = await handler.handle(parsed);
    expect(mutation.upserts?.interfaces?.[0].maxSpeedGbps).toBeNull();
  });

  it('stores a 0x-form GUID in the sysfs form outside InfiniBand zones too', async () => {
    const parsed = handler.schema.parse([{ mlx5_name: 'mlx5_0', guid: '0xA088C20300E10000' }]);
    const mutation = await handler.handle(parsed);
    expect(mutation.upserts?.interfaces?.[0].guid).toBe('a088:c203:00e1:0000');
  });

  it('warns on malformed row but keeps the rest', async () => {
    const parsed = handler.schema.parse([{ mlx5_name: 'mlx5_0', guid: 'x' }, { guid: 'y' }]);
    const mutation = await handler.handle(parsed);
    expect(mutation.upserts?.interfaces).toHaveLength(1);
    expect(mutation.warnings?.[0]).toMatch(/ib_data\[1\]/);
  });

  describe('in an InfiniBand zone', () => {
    const ibZone: Pick<CollectorContext, 'zoneEastWestNetworkType'> = {
      zoneEastWestNetworkType: ZoneEastWestNetworkType.INFINIBAND,
    };
    const run = (rows: unknown[]) => handler.handle(handler.schema.parse(rows), { ...fakeCtx, ...ibZone });
    const GUID = 'a088:c203:00e1:0000';

    it('keeps the GUID and marks the upsert keep-stored', async () => {
      const mutation = await run([{ mlx5_name: 'mlx5_0', guid: GUID, link_type: 'InfiniBand', max_speed_gbps: 800 }]);
      expect(mutation.upserts?.interfaces?.[0]).toMatchObject({ guid: GUID, keepStoredValues: true });
    });

    it('stores the port GUID and warns when the node GUID differs from it', async () => {
      const mutation = await run([
        { mlx5_name: 'mlx5_0', guid: GUID, node_guid: 'a088:c203:00e1:0000', link_type: 'InfiniBand' },
        { mlx5_name: 'mlx5_1', guid: 'a288:c2ff:fee1:0001', node_guid: 'a088:c203:00e1:0001', link_type: 'InfiniBand' },
      ]);

      expect(mutation.upserts?.interfaces?.map((iface) => iface.guid)).toEqual([GUID, 'a288:c2ff:fee1:0001']);
      expect(mutation.warnings).toEqual([
        'ib_data[1] mlx5_1 port GUID a288:c2ff:fee1:0001 differs from node GUID a088:c203:00e1:0001; the port GUID is stored',
      ]);
    });

    it('normalises a UFM-style GUID to the sysfs form', async () => {
      const mutation = await run([{ mlx5_name: 'mlx5_0', guid: '0xA088C20300E10000', link_type: 'InfiniBand' }]);
      expect(mutation.upserts?.interfaces?.[0].guid).toBe(GUID);
      expect(mutation.warnings).toBeUndefined();
    });

    it.each([
      ['not-a-guid', /not a 64-bit GUID/],
      ['0000:0000:0000:0000', /all-zero GUID/],
    ])('treats %s as unreadable and warns', async (guid, warning) => {
      const mutation = await run([{ mlx5_name: 'mlx5_0', guid, link_type: 'InfiniBand' }]);
      expect(mutation.upserts?.interfaces?.[0]).toMatchObject({ name: 'mlx5_0', guid: null });
      expect(mutation.warnings?.[0]).toMatch(warning);
    });

    it.each([
      [800, 'INFINIBAND_XDR'],
      [400, 'INFINIBAND_NDR'],
      [200, 'INFINIBAND_HDR'],
      [100, 'INFINIBAND_EDR'],
      [56, 'INFINIBAND_FDR'],
    ])('types a %i Gb/s InfiniBand port as %s when the rate string names no generation', async (gbps, type) => {
      const mutation = await run([{ mlx5_name: 'mlx5_0', guid: GUID, link_type: 'InfiniBand', max_speed_gbps: gbps }]);
      expect(mutation.upserts?.interfaces?.[0].type).toBe(type);
    });

    it('takes the generation from the rate string before the rated speed', async () => {
      const mutation = await run([
        {
          mlx5_name: 'mlx5_0',
          guid: GUID,
          link_type: 'InfiniBand',
          speed: '200 Gb/sec (2X NDR)',
          max_speed_gbps: 200,
        },
      ]);
      expect(mutation.upserts?.interfaces?.[0].type).toBe('INFINIBAND_NDR');
    });

    it('leaves the type empty for RoCE ports, unknown speeds and unmapped speeds', async () => {
      const mutation = await run([
        { mlx5_name: 'mlx5_0', guid: GUID, link_type: 'Ethernet', max_speed_gbps: 400 },
        { mlx5_name: 'mlx5_1', guid: 'a088:c203:00e1:0001', link_type: 'InfiniBand', max_speed_gbps: null },
        { mlx5_name: 'mlx5_2', guid: 'a088:c203:00e1:0002', link_type: 'InfiniBand', max_speed_gbps: 50 },
      ]);
      expect(mutation.upserts?.interfaces?.map((i) => i.type)).toEqual([null, null, null]);
    });

    it('keeps a port whose sysfs files were unreadable instead of dropping it', async () => {
      const mutation = await run([
        { mlx5_name: 'mlx5_0', guid: null, link_type: null, pci_device_id: null, port_state: null },
      ]);
      expect(mutation.warnings).toBeUndefined();
      expect(mutation.upserts?.interfaces?.[0]).toMatchObject({ name: 'mlx5_0', guid: null });
    });

    it('keeps a port whose link state flags were unreadable', async () => {
      const mutation = await run([{ mlx5_name: 'mlx5_0', guid: GUID, link_oper_up: null, link_physical_up: null }]);
      expect(mutation.warnings).toBeUndefined();
      expect(mutation.upserts?.interfaces?.[0]).toMatchObject({
        name: 'mlx5_0',
        linkOperUp: null,
        linkPhysicalUp: null,
      });
    });

    it('warns when one mlx5 device name is reported twice', async () => {
      const mutation = await run([
        { mlx5_name: 'mlx5_0', guid: GUID, link_type: 'InfiniBand' },
        { mlx5_name: 'mlx5_0', guid: 'a088:c203:00e1:0001', link_type: 'InfiniBand' },
      ]);
      expect(mutation.upserts?.interfaces).toHaveLength(2);
      expect(mutation.warnings?.[0]).toMatch(/mlx5_0 reported more than once/);
    });
  });

  describe('outside an InfiniBand zone', () => {
    it.each([null, ZoneEastWestNetworkType.ETHERNET, ZoneEastWestNetworkType.ROCE])(
      'behaves as before for east-west type %s',
      async (zoneEastWestNetworkType) => {
        const mutation = await handler.handle(handler.schema.parse(fixture('happy')), {
          ...fakeCtx,
          zoneEastWestNetworkType,
        });
        const legacy = await handler.handle(handler.schema.parse(fixture('happy')));
        expect(mutation).toEqual(legacy);
        expect(mutation.upserts?.interfaces?.[0]).not.toHaveProperty('keepStoredValues');
      },
    );

    it('still drops a port without a GUID', async () => {
      const mutation = await handler.handle(handler.schema.parse([{ mlx5_name: 'mlx5_0', guid: null }]), fakeCtx);
      expect(mutation.upserts).toBeUndefined();
      expect(mutation.warnings?.[0]).toMatch(/ib_data\[0\]/);
    });
  });
});

describe('infinibandType', () => {
  it('reads the generation token case-insensitively', () => {
    expect(infinibandType('400 Gb/sec (4X ndr)', null)).toBe(InterfaceType.INFINIBAND_NDR);
  });

  it('falls back to the rated speed and then to null', () => {
    expect(infinibandType('100 Gb/sec', 100)).toBe(InterfaceType.INFINIBAND_EDR);
    expect(infinibandType(null, 40)).toBeNull();
    expect(infinibandType(null, null)).toBeNull();
  });
});
