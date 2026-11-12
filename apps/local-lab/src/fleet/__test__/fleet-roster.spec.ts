import type { BareMetalNode } from '@repo/local-lab-contract';
import { describe, expect, it } from 'vitest';

import { bmDeviceUuid, simDeviceUuid } from '../../common/hub-client';
import { resolveRoster, type RosterVmNode } from '../fleet-roster';

const bmNode = (over: Partial<BareMetalNode> & { name: string }): BareMetalNode => ({
  bmc_ip: '10.10.0.5',
  bmc_mac: 'aa:bb:cc:dd:ee:01',
  pxe_mac: 'aa:bb:cc:dd:ee:02',
  arch: null,
  system_id: null,
  ...over,
});

const seeded = (...names: string[]): RosterVmNode[] =>
  names.map((name, i) => ({ name, seed: 'server', data_mac: `52:54:00:da:00:0${i + 1}` }));

describe('resolveRoster', () => {
  it('derives vm device ids from the flat node index', () => {
    expect(resolveRoster({ vmNodes: () => seeded('node1', 'node2'), baremetalNodes: () => [] })).toEqual([
      {
        name: 'node1',
        kind: 'vm',
        deviceId: simDeviceUuid(0),
        pxeMac: '52:54:00:da:00:01',
        bmcIp: null,
        zone: null,
        systemId: null,
        dormant: false,
      },
      {
        name: 'node2',
        kind: 'vm',
        deviceId: simDeviceUuid(1),
        pxeMac: '52:54:00:da:00:02',
        bmcIp: null,
        zone: null,
        systemId: null,
        dormant: false,
      },
    ]);
  });

  it('marks a seed: none vm dormant with no device id while later positions keep their index-derived ids', () => {
    const roster = resolveRoster({
      vmNodes: () => [
        { name: 'cpu-1', seed: 'server', data_mac: '52:54:00:da:00:01' },
        { name: 'onb-1', seed: 'commissioning', data_mac: '52:54:00:da:00:02' },
        { name: 'disc-1', seed: 'none', data_mac: '52:54:00:da:00:03' },
        { name: 'cpu-4', seed: 'server', data_mac: '52:54:00:da:00:04' },
      ],
      baremetalNodes: () => [],
    });

    expect(roster.map((n) => [n.name, n.dormant, n.deviceId])).toEqual([
      ['cpu-1', false, simDeviceUuid(0)],
      ['onb-1', false, simDeviceUuid(1)],
      ['disc-1', true, null],
      ['cpu-4', false, simDeviceUuid(3)],
    ]);
  });

  it('uses each vm data mac as its pxe mac and leaves a dormant vm without one', () => {
    const roster = resolveRoster({
      vmNodes: () => [
        { name: 'cpu-1', seed: 'server', data_mac: '52:54:00:da:00:01' },
        { name: 'onb-1', seed: 'commissioning', data_mac: '52:54:00:da:00:02' },
        { name: 'disc-1', seed: 'none', data_mac: '52:54:00:da:00:03' },
      ],
      baremetalNodes: () => [],
    });

    expect(roster.map((n) => [n.name, n.pxeMac])).toEqual([
      ['cpu-1', '52:54:00:da:00:01'],
      ['onb-1', '52:54:00:da:00:02'],
      ['disc-1', null],
    ]);
  });

  it('derives bare-metal device ids from the pxe mac and carries bmc ip and zone', () => {
    expect(
      resolveRoster({
        vmNodes: () => [],
        baremetalNodes: () => [bmNode({ name: 'bm-1', pxe_mac: '00:00:5e:00:53:b4', zone: 'sim-zone1' })],
      }),
    ).toEqual([
      {
        name: 'bm-1',
        kind: 'baremetal',
        deviceId: bmDeviceUuid('00:00:5e:00:53:b4'),
        pxeMac: '00:00:5e:00:53:b4',
        bmcIp: '10.10.0.5',
        zone: 'sim-zone1',
        systemId: null,
        dormant: false,
      },
    ]);
  });

  it('concatenates vm rows before bare-metal rows when both rosters carry entries', () => {
    const roster = resolveRoster({
      vmNodes: () => seeded('node1', 'node2'),
      baremetalNodes: () => [bmNode({ name: 'bm-1' }), bmNode({ name: 'bm-2', pxe_mac: '00:00:5e:00:53:b5' })],
    });

    expect(roster.map((n) => [n.name, n.kind])).toEqual([
      ['node1', 'vm'],
      ['node2', 'vm'],
      ['bm-1', 'baremetal'],
      ['bm-2', 'baremetal'],
    ]);
    expect(roster.map((n) => n.deviceId)).toEqual([
      simDeviceUuid(0),
      simDeviceUuid(1),
      bmDeviceUuid('aa:bb:cc:dd:ee:02'),
      bmDeviceUuid('00:00:5e:00:53:b5'),
    ]);
  });

  it('returns the bare-metal roster alone when no vm node is enabled', () => {
    const roster = resolveRoster({ vmNodes: () => [], baremetalNodes: () => [bmNode({ name: 'bm-1' })] });

    expect(roster.map((n) => n.kind)).toEqual(['baremetal']);
  });

  it('returns an empty roster when both planes are off', () => {
    expect(resolveRoster({ vmNodes: () => [], baremetalNodes: () => [] })).toEqual([]);
  });

  it('drops a bare-metal machine with a blank pxe mac, whose device id would not be derivable', () => {
    const roster = resolveRoster({
      vmNodes: () => [],
      baremetalNodes: () => [bmNode({ name: 'bm-blank', pxe_mac: '   ' }), bmNode({ name: 'bm-ok' })],
    });

    expect(roster.map((n) => n.name)).toEqual(['bm-ok']);
  });

  it('reports null zone and null bmc ip for a machine written before zone existed', () => {
    const [node] = resolveRoster({
      vmNodes: () => [],
      baremetalNodes: () => [bmNode({ name: 'bm-legacy', bmc_ip: '' })],
    });

    expect(node).toMatchObject({ zone: null, bmcIp: null });
  });

  it('carries the bare-metal system id into the roster', () => {
    const [node] = resolveRoster({
      vmNodes: () => [],
      baremetalNodes: () => [bmNode({ name: 'bm-1', system_id: 'System.Embedded.1' })],
    });

    expect(node).toMatchObject({ systemId: 'System.Embedded.1' });
  });
});
