import type { RackElevation } from '@repo/api-client';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  deviceRoleLabel,
  FacilityIdBadge,
  RACK_STATUS_OPTIONS,
  RackElevationTables,
  rackFaceLabel,
  rackPositionLabel,
  RackSpaceBar,
} from '../rack-views';

afterEach(cleanup);

const pdu = { id: '11111111-1111-1111-1111-111111111111', name: 'pdu-a', role: 'PDU' as const };
const server = { id: '22222222-2222-2222-2222-222222222222', name: 'gpu-01', role: 'Server' as const };

describe('rack labels', () => {
  it('names a missing position 0U and keeps half units', () => {
    expect(rackPositionLabel(null)).toBe('0U');
    expect(rackPositionLabel(10.5)).toBe('U10.5');
  });

  it('derives a label for every rack status', () => {
    expect(RACK_STATUS_OPTIONS.map((option) => option.label)).toEqual(['Active', 'Planned', 'Reserved', 'Deprecated']);
  });

  it('spells faces and multi-word roles out', () => {
    expect(rackFaceLabel('REAR')).toBe('Rear');
    expect(deviceRoleLabel('PatchPanel')).toBe('Patch panel');
    expect(deviceRoleLabel('PDU')).toBe('PDU');
    expect(deviceRoleLabel(null)).toBe('No role');
  });
});

describe('FacilityIdBadge', () => {
  it('renders the floor number with a hash and nothing without one', () => {
    const { container, rerender } = render(<FacilityIdBadge facilityId="15" />);
    expect(screen.getByText('#15')).toBeTruthy();
    rerender(<FacilityIdBadge facilityId={null} />);
    expect(container.textContent).toBe('');
  });
});

describe('RackSpaceBar', () => {
  it('labels the detailed bar with units and percent', () => {
    render(<RackSpaceBar rack={{ usedU: 21, heightU: 42, utilizationPct: 50 }} detailed />);
    expect(screen.getByText('21 / 42U · 50%')).toBeTruthy();
  });
});

describe('RackElevationTables', () => {
  it('lists units highest first per face and the 0U devices in the strip', () => {
    const elevation: RackElevation = {
      units: [
        { unit: 1, face: 'FRONT', occupied: true, device: { ...server, heightU: 1, position: 1 } },
        { unit: 2, face: 'FRONT', occupied: false, device: null },
        { unit: 1, face: 'REAR', occupied: false, device: null },
        { unit: 2, face: 'REAR', occupied: false, device: null },
      ],
      zeroU: [{ ...pdu, face: 'REAR' }],
    };

    render(
      <RackElevationTables
        elevation={elevation}
        isPending={false}
        renderDevice={(device) => <span key={device.id}>{device.name}</span>}
      />,
    );

    const units = screen.getAllByText(/^U\d$/).map((cell) => cell.textContent);
    expect(units).toEqual(['U2', 'U1', 'U2', 'U1']);
    expect(screen.getByText('gpu-01')).toBeTruthy();
    expect(screen.getByText('pdu-a')).toBeTruthy();
  });

  it('says so when no device is racked without a position', () => {
    render(<RackElevationTables elevation={{ units: [], zeroU: [] }} isPending={false} renderDevice={() => null} />);
    expect(screen.getByText('No devices racked without a position.')).toBeTruthy();
  });
});
