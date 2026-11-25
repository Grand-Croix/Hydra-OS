import type { RackElevation } from '@repo/api-client';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { Server } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  deviceRoleLabel,
  deviceRoleTone,
  FacilityIdBadge,
  RACK_STATUS_OPTIONS,
  RackElevationDrawing,
  rackElevationLayout,
  rackFaceLabel,
  rackPositionLabel,
  RackSpaceBar,
  useRackElevationPanel,
} from '../rack-views';

let panelId: string | undefined;

vi.mock('../../hooks/use-url-panel', () => ({
  useUrlPanel: () => ({
    panelId,
    openPanel: (id: string | undefined) => {
      panelId = id;
    },
    closePanel: () => {
      panelId = undefined;
    },
    stepPanel: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  panelId = undefined;
});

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
    expect(deviceRoleLabel('Bridge')).toBe('Zone Controller');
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

describe('deviceRoleTone', () => {
  it('colors devices by role family', () => {
    expect(deviceRoleTone('Server')).toBe('compute');
    expect(deviceRoleTone('NetworkSwitch')).toBe('network');
    expect(deviceRoleTone('PDU')).toBe('power');
    expect(deviceRoleTone('CDU')).toBe('cooling');
    expect(deviceRoleTone('RackBrush')).toBe('passive');
    expect(deviceRoleTone(null)).toBe('other');
  });
});

describe('rackElevationLayout', () => {
  it('merges a multi-unit device into one span per face from the starting unit', () => {
    const device = { ...server, heightU: 2, position: 5 };
    const layout = rackElevationLayout([
      { unit: 5, face: 'FRONT', occupied: true, device },
      { unit: 6, face: 'FRONT', occupied: true, device },
      { unit: 7, face: 'FRONT', occupied: false, device: null },
      { unit: 5, face: 'REAR', occupied: false, device: null },
      { unit: 6, face: 'REAR', occupied: false, device: null },
      { unit: 7, face: 'REAR', occupied: false, device: null },
    ]);
    expect(layout).toEqual({
      startingUnit: 5,
      heightU: 3,
      mounted: [{ device, face: 'FRONT', bottomUnit: 5, spanU: 2 }],
    });
  });

  it('clips a device that runs past the top of the rack', () => {
    const device = { ...server, heightU: 2, position: 2 };
    const layout = rackElevationLayout([
      { unit: 1, face: 'FRONT', occupied: false, device: null },
      { unit: 2, face: 'FRONT', occupied: true, device },
    ]);
    expect(layout.mounted).toEqual([{ device, face: 'FRONT', bottomUnit: 2, spanU: 1 }]);
  });
});

describe('RackElevationDrawing', () => {
  it('draws the racked device and the 0U strip', () => {
    const elevation: RackElevation = {
      units: [
        { unit: 1, face: 'FRONT', occupied: true, device: { ...server, heightU: 1, position: 1 } },
        { unit: 1, face: 'REAR', occupied: false, device: null },
      ],
      zeroU: [{ ...pdu, face: 'REAR' }],
    };
    render(
      <RackElevationDrawing
        elevation={elevation}
        isPending={false}
        deviceView={() => ({ icon: Server, link: null })}
      />,
    );
    expect(screen.getByText('gpu-01')).toBeTruthy();
    expect(screen.getByRole('region', { name: '0U devices' }).textContent).toContain('pdu-a');
  });
});

describe('useRackElevationPanel', () => {
  const elevation: RackElevation = {
    units: [
      { unit: 1, face: 'FRONT', occupied: true, device: { ...server, heightU: 1, position: 1 } },
      { unit: 1, face: 'REAR', occupied: false, device: null },
    ],
    zeroU: [{ ...pdu, face: 'REAR' }],
  };

  function renderPanel() {
    const link = vi.fn((kind: string, id: string) => ({ to: `/${kind}/${id}` }));
    return renderHook(() =>
      useRackElevationPanel({ elevation, icon: () => Server, link, hasPanel: (kind) => kind === 'pdu' }),
    );
  }

  it('maps each device to its role kind and only selects kinds that have a panel', () => {
    const { result } = renderPanel();

    const pduView = result.current.deviceView(pdu);
    const serverView = result.current.deviceView(server);

    expect(pduView.icon).toBe(Server);
    expect(pduView.link).toEqual({ to: `/pdu/${pdu.id}` });
    expect(pduView.onSelect).toBeTypeOf('function');
    expect(serverView.link).toEqual({ to: `/server/${server.id}` });
    expect(serverView.onSelect).toBeUndefined();
  });

  it('opens the url panel device and keeps its kind after it closes', () => {
    const { result, rerender } = renderPanel();

    act(() => result.current.deviceView(pdu).onSelect?.());
    rerender();
    expect(result.current.panel).toEqual({ kind: 'pdu', id: pdu.id });

    act(() => result.current.closePanel());
    rerender();
    expect(result.current.panel).toEqual({ kind: 'pdu', id: undefined });
  });

  it('ignores a url panel id that is not a device in the drawing', () => {
    panelId = '33333333-3333-3333-3333-333333333333';
    const { result } = renderPanel();

    expect(result.current.panel).toBeUndefined();
  });
});
