import { InterfaceType, IpStatus } from '@repo/database';
import { describe, expect, it } from 'vitest';
import { NOT_CABLED } from '../../connected-endpoint/connected-endpoint.service';
import { InterfacePresenter } from '../interface.presenter';
import { InterfaceRecord } from '../interface.record';

const baseRow = {
  id: 'if-1',
  name: 'eth0',
  type: null,
  enabled: true,
  mtu: null,
  macAddress: 'aa:bb:cc:dd:ee:ff',
  speed: null,
  mgmtOnly: false,
  markConnected: true,
  untagged: false,
  mode: null,
  description: null,
  linkType: null,
  guid: null,
  portState: null,
  maxSpeedGbps: null,
  pciDeviceId: null,
  lldpNeighborName: null,
  lldpNeighborPort: null,
  lldpNeighborDescr: null,
  lldpNeighborMgmtIp: null,
  driver: 'mlx5_core',
  operstate: 'up',
  linkOperUp: true,
  linkPhysicalUp: true,
  deviceId: 'dev-1',
  lagId: null,
  parentId: null,
  deletedAt: null,
  device: { id: 'dev-1', name: 'gpu-01', role: 'Server' as const },
  lag: null,
  parent: null,
  ipAddresses: [],
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

const record = (row: typeof baseRow & Partial<InterfaceRecord['data']>): InterfaceRecord =>
  InterfaceRecord.fromRow(row);

const ip = {
  id: 'ip-1',
  address: '10.0.0.5/24',
  status: IpStatus.ACTIVE,
  dnsName: null,
  vrf: { id: 'vrf-1', name: 'oob' },
};

describe('InterfacePresenter.toResponse', () => {
  it('projects each IP to its contract fields with the VRF summary', () => {
    const out = InterfacePresenter.toResponse(record({ ...baseRow, ipAddresses: [ip] }), [], NOT_CABLED);

    expect(out.ipAddresses).toEqual([ip]);
    expect(Object.keys(out.ipAddresses[0])).toEqual(['id', 'address', 'status', 'dnsName', 'vrf']);
  });

  it('maps the device summary and the observed link fields', () => {
    const out = InterfacePresenter.toResponse(record(baseRow), [], NOT_CABLED);

    expect(out.device).toEqual({ id: 'dev-1', name: 'gpu-01', role: 'Server' });
    expect(out).toMatchObject({ driver: 'mlx5_core', operstate: 'up', linkOperUp: true, linkPhysicalUp: true });
    expect(out.lag).toBeNull();
  });

  it('marks an uncabled interface occupied when markConnected is set', () => {
    const out = InterfacePresenter.toResponse(record(baseRow), [], NOT_CABLED);

    expect(out.pathStatus).toBe('notCabled');
    expect(out.cable).toBeNull();
    expect(out.occupied).toBe(true);
  });

  it('leaves an uncabled interface unoccupied when markConnected is off', () => {
    const out = InterfacePresenter.toResponse(record({ ...baseRow, markConnected: false }), [], NOT_CABLED);

    expect(out.occupied).toBe(false);
  });
});

describe('InterfacePresenter.toDetail', () => {
  it('adds child interfaces and LAG members as type and enabled summaries', () => {
    const member = { id: 'if-2', name: 'eth1', type: InterfaceType.ETHERNET_25G, enabled: false };

    const out = InterfacePresenter.toDetail(record({ ...baseRow, children: [member], lagMembers: [] }), [], NOT_CABLED);

    expect(out.children).toEqual([member]);
    expect(out.lagMembers).toEqual([]);
  });
});
