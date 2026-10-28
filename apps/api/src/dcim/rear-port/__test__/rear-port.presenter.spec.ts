import type { Connection } from '@repo/api-client';
import { PortType } from '@repo/database';
import { describe, expect, it } from 'vitest';
import { FrontPortPresenter } from '../../front-port/front-port.presenter';
import { FrontPortRecord } from '../../front-port/front-port.record';
import { RearPortPresenter } from '../rear-port.presenter';
import { RearPortRecord } from '../rear-port.record';

const createdAt = new Date('2026-01-01T00:00:00Z');
const device = { id: 'panel-1', name: 'patch-panel-01', role: null };
const connection: Connection = { cable: null, connectedEndpoint: null, pathStatus: 'notCabled', occupied: false };
const rearPorts = [
  { id: 'rp-1', name: 'RP-01', positions: 12 },
  { id: 'rp-2', name: 'RP-02', positions: 12 },
];
const frontPorts = Array.from({ length: 24 }, (_, index) => {
  const rearPort = rearPorts[Math.floor(index / 12)];
  return {
    id: `fp-${index + 1}`,
    name: `FP-${String(index + 1).padStart(2, '0')}`,
    rearPortId: rearPort.id,
    rearPortPosition: (index % 12) + 1,
  };
});

function rearPortRecord(rearPort: (typeof rearPorts)[number]): RearPortRecord {
  return RearPortRecord.fromRow({
    ...rearPort,
    type: PortType.MPO,
    description: null,
    deviceId: device.id,
    device,
    frontPorts: frontPorts
      .filter((port) => port.rearPortId === rearPort.id)
      .map(({ id, name, rearPortPosition }) => ({ id, name, rearPortPosition })),
    createdAt,
    updatedAt: createdAt,
  });
}

function frontPortRecord(frontPort: (typeof frontPorts)[number]): FrontPortRecord {
  const rearPort = rearPorts.find((port) => port.id === frontPort.rearPortId);
  return FrontPortRecord.fromRow({
    ...frontPort,
    type: PortType.LC,
    description: null,
    deviceId: device.id,
    device,
    rearPort,
    createdAt,
    updatedAt: createdAt,
  });
}

describe('rear to front port mapping on a 2 rear / 24 front patch panel', () => {
  it('lists the 12 front ports of each rear port in position order', () => {
    const [first, second] = rearPorts.map((port) => RearPortPresenter.toResponse(rearPortRecord(port), connection, []));

    expect(first.frontPorts.map((port) => port.name)).toEqual(frontPorts.slice(0, 12).map((port) => port.name));
    expect(second.frontPorts.map((port) => port.name)).toEqual(frontPorts.slice(12).map((port) => port.name));
    expect(second.frontPorts.map((port) => port.rearPortPosition)).toEqual(
      Array.from({ length: 12 }, (_, index) => index + 1),
    );
    expect(first).toMatchObject({ device, positions: 12, tags: [] });
  });

  it('nests the rear port and its position on each front port read', () => {
    const fp01 = FrontPortPresenter.toResponse(frontPortRecord(frontPorts[0]), connection, []);
    const fp13 = FrontPortPresenter.toResponse(frontPortRecord(frontPorts[12]), connection, []);
    const fp24 = FrontPortPresenter.toResponse(frontPortRecord(frontPorts[23]), connection, []);

    expect(fp01).toMatchObject({ name: 'FP-01', rearPort: rearPorts[0], rearPortPosition: 1, device });
    expect(fp13).toMatchObject({ name: 'FP-13', rearPort: rearPorts[1], rearPortPosition: 1 });
    expect(fp24).toMatchObject({ name: 'FP-24', rearPort: rearPorts[1], rearPortPosition: 12 });
  });
});
