import type { DcimConsolePort, DcimFrontPort, DcimPowerOutlet, DcimPowerPort, DcimRearPort } from '@repo/api-client';
import { createEntityPanel } from '@repo/ui/components/entity-panel';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useList, useItem, granted } = vi.hoisted(() => ({
  useList: vi.fn(),
  useItem: vi.fn(),
  granted: { permissions: new Set(['dcim:update', 'dcim:delete']), isLoading: false },
}));

vi.mock('~/hooks/use-permissions', () => ({
  usePermissions: () => {
    const can = (resource: string, action: string) => granted.permissions.has(`${resource}:${action}`);
    return {
      can,
      gate: (resource: string, action: string) => ({
        visible: granted.isLoading || can(resource, action),
        disabled: granted.isLoading,
      }),
      isLoading: granted.isLoading,
      permissions: granted.permissions,
    };
  },
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getZones: { useQuery: () => ({ data: undefined }) },
    listDcimRacks: { useQuery: () => ({ data: undefined }) },
    listDcimFrontPorts: { useQuery: () => ({ data: undefined, isPending: false }) },
  },
}));
vi.mock('~/components/tag-filter', () => ({
  TableTagFilter: () => <div>tag filter</div>,
  useTagIdParam: () => [],
}));
vi.mock('~/components/tags-editor', () => ({ TagsEditor: () => <div>tags editor</div> }));
vi.mock('~/components/entity-panel', () => ({ EntityPanel: () => null }));
vi.mock('~/components/connection-card', () => ({
  CableCell: () => <span>cable cell</span>,
  FarEndCell: () => <span>far end cell</span>,
  ConnectionActions: () => null,
  ConnectionCard: () => <div>connection card</div>,
}));
vi.mock('../port-kinds', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../port-kinds')>();
  return {
    ...actual,
    PORT_KINDS: {
      ...actual.PORT_KINDS,
      console: { ...actual.PORT_KINDS.console, useList, useItem },
      powerPort: { ...actual.PORT_KINDS.powerPort, useList, useItem },
      powerOutlet: { ...actual.PORT_KINDS.powerOutlet, useList, useItem },
      frontPort: { ...actual.PORT_KINDS.frontPort, useList, useItem },
      rearPort: { ...actual.PORT_KINDS.rearPort, useList, useItem },
    },
  };
});

import { PortDetailLayout, PortDetailOverview } from '../port-detail';
import { PortList } from '../port-list';
import { consolePortPanel } from '../port-panel';

window.scrollTo = vi.fn();
vi.stubGlobal(
  'matchMedia',
  vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
);

const PortPanel = createEntityPanel<'consolePort'>({ consolePort: consolePortPanel });

const port: DcimConsolePort = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'CON-01',
  type: 'RJ45',
  speed: 115200,
  description: 'Serial to leaf-01',
  deviceId: '22222222-2222-4222-8222-222222222222',
  device: { id: '22222222-2222-4222-8222-222222222222', name: 'leaf-01', role: 'Switch' },
  cable: null,
  connectedEndpoint: null,
  pathStatus: 'notCabled',
  occupied: false,
  tags: [{ id: '33333333-3333-4333-8333-333333333333', name: 'oob', slug: 'oob', color: '9e9e9e' }],
  createdAt: new Date('2026-10-01T00:00:00Z'),
  updatedAt: new Date('2026-10-02T00:00:00Z'),
};

const meta = { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 };

const pdu = { id: '44444444-4444-4444-8444-444444444444', name: 'pdu-r01-a', role: 'PDU' as const };
const cable = { id: '55555555-5555-4555-8555-555555555555', label: 'gpu-01 PSU1', status: 'CONNECTED' as const };

const psu: DcimPowerPort = {
  ...port,
  name: 'PSU1',
  type: 'IEC_C14',
  maximumDraw: 1600,
  allocatedDraw: 48,
  description: null,
  feedSide: 'A',
  cable,
  connectedEndpoint: {
    cable,
    port: { id: '66666666-6666-4666-8666-666666666666', name: 'Bank1-1', type: 'POWER_OUTLET' },
    device: pdu,
    circuit: null,
  },
  pathStatus: 'complete',
  occupied: true,
};

const outlet: DcimPowerOutlet = {
  ...port,
  name: 'Bank1-1',
  type: 'IEC_C13',
  description: null,
  feedLegPhase: 'B',
  feedSide: 'B',
  device: pdu,
  deviceId: pdu.id,
  powerPort: { id: '77777777-7777-4777-8777-777777777777', name: 'Power Inlet', feedSide: null },
};

function renderInApp(node: ReactNode, url = '/') {
  const rootRoute = createRootRoute({ component: () => node });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: [url] }) });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('PortList', () => {
  beforeEach(() => vi.clearAllMocks());

  it('renders a row per port with its device, type and speed', async () => {
    useList.mockReturnValue({ rows: [port], meta, isPending: false, isLoading: false, isFetching: false });

    renderInApp(<PortList kind="console" name="console-ports" />);

    expect(await screen.findByText('CON-01')).toBeInTheDocument();
    expect(screen.getByText('leaf-01')).toBeInTheDocument();
    expect(screen.getByText('RJ-45')).toBeInTheDocument();
    expect(screen.getByText('115,200 bps')).toBeInTheDocument();
  });

  it('shows the empty message when no port matches', async () => {
    useList.mockReturnValue({
      rows: [],
      meta: { ...meta, totalItems: 0 },
      isPending: false,
      isLoading: false,
      isFetching: false,
    });

    renderInApp(<PortList kind="console" name="console-ports" />);

    expect(await screen.findByText('No console ports found')).toBeInTheDocument();
  });

  it('swaps the card for the blank slate when the unfiltered list is empty', async () => {
    useList.mockReturnValue({
      rows: [],
      meta: { ...meta, totalItems: 0 },
      isPending: false,
      isLoading: false,
      isFetching: false,
    });

    renderInApp(<PortList kind="console" name="console-ports" blankSlate={<p>Add the first console port</p>} />);

    expect(await screen.findByText('Add the first console port')).toBeInTheDocument();
    expect(screen.queryByText('No console ports found')).not.toBeInTheDocument();
  });
});

describe('PortList power kinds', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the draw in watts and the feed badge on a power port row', async () => {
    useList.mockReturnValue({ rows: [psu], meta, isPending: false, isLoading: false, isFetching: false });

    renderInApp(<PortList kind="powerPort" name="power-ports" />);

    expect(await screen.findByText('PSU1')).toBeInTheDocument();
    expect(screen.getByText('IEC C14')).toBeInTheDocument();
    expect(screen.getByText('1,600 W')).toBeInTheDocument();
    expect(screen.getByText('48 W')).toBeInTheDocument();
    expect(screen.getByText('Feed A')).toBeInTheDocument();
  });

  it('shows the inlet chip, feed and feed leg on a power outlet row', async () => {
    useList.mockReturnValue({ rows: [outlet], meta, isPending: false, isLoading: false, isFetching: false });

    renderInApp(<PortList kind="powerOutlet" name="power-outlets" />);

    expect(await screen.findByText('Bank1-1')).toBeInTheDocument();
    expect(screen.getByText('Power Inlet')).toBeInTheDocument();
    expect(screen.getByText('Feed B')).toBeInTheDocument();
    expect(screen.getByText('Phase B')).toBeInTheDocument();
  });

  it('sends the feed and feed leg pills from the URL as the filters query', async () => {
    useList.mockReturnValue({ rows: [outlet], meta, isPending: false, isLoading: false, isFetching: false });

    renderInApp(<PortList kind="powerOutlet" name="power-outlets" />, '/?filters=feedSide:eq:A|feedLegPhase:eq:B');

    expect(await screen.findByLabelText('Feed = A')).toBeInTheDocument();
    expect(screen.getByLabelText('Feed leg = B')).toBeInTheDocument();
    expect(useList).toHaveBeenLastCalledWith(expect.objectContaining({ filters: 'feedSide:eq:A|feedLegPhase:eq:B' }));
  });
});

const rearPort: DcimRearPort = {
  ...port,
  id: '88888888-8888-4888-8888-888888888888',
  name: 'Rear1',
  type: 'LC',
  positions: 12,
  frontPorts: [
    { id: '99999999-9999-4999-8999-999999999991', name: 'Front1', rearPortPosition: 1 },
    { id: '99999999-9999-4999-8999-999999999992', name: 'Front2', rearPortPosition: 2 },
  ],
};

const frontPort: DcimFrontPort = {
  ...port,
  id: '99999999-9999-4999-8999-999999999991',
  name: 'Front1',
  type: 'LC',
  rearPortPosition: 1,
  rearPortId: rearPort.id,
  rearPort: { id: rearPort.id, name: 'Rear1', positions: 12 },
};

describe('PortList patch panel kinds', () => {
  beforeEach(() => vi.clearAllMocks());

  it('links a front port row to its rear port and shows the position', async () => {
    useList.mockReturnValue({ rows: [frontPort], meta, isPending: false, isLoading: false, isFetching: false });

    renderInApp(<PortList kind="frontPort" name="front-ports" />);

    expect(await screen.findByText('Front1')).toBeInTheDocument();
    expect(screen.getByText('Rear1')).toBeInTheDocument();
    expect(screen.getAllByText('LC').length).toBeGreaterThan(0);
  });

  it('counts the front ports mapped onto a rear port row', async () => {
    useList.mockReturnValue({ rows: [rearPort], meta, isPending: false, isLoading: false, isFetching: false });

    renderInApp(<PortList kind="rearPort" name="rear-ports" />);

    expect(await screen.findByText('Rear1')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });
});

describe('rear port detail', () => {
  it('adds the front ports card under the port facts', async () => {
    useItem.mockReturnValue({ item: rearPort, isPending: false });

    renderInApp(<PortDetailOverview kind="rearPort" portId={rearPort.id} />);

    expect(await screen.findByText('Front ports mapped onto this rear port, by position.')).toBeInTheDocument();
    expect(screen.getByText('Positions')).toBeInTheDocument();
  });
});

describe('PortList pills', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reads the device scope, role, type and cable state pills back from the URL', async () => {
    useList.mockReturnValue({ rows: [port], meta, isPending: false, isLoading: false, isFetching: false });

    renderInApp(
      <PortList kind="console" name="console-ports" />,
      '/?filters=device:contains:leaf|deviceRole:eq:Switch|type:eq:RJ45|occupied:eq:No',
    );

    for (const label of ['Device ~ leaf', 'Device role = Switch', 'Type = RJ45', 'Occupied = No']) {
      expect(await screen.findByLabelText(label)).toBeInTheDocument();
    }
    expect(screen.getByText('tag filter')).toBeInTheDocument();
  });

  it('keeps the card instead of the blank slate while a pill is set', async () => {
    useList.mockReturnValue({
      rows: [],
      meta: { ...meta, totalItems: 0 },
      isPending: false,
      isLoading: false,
      isFetching: false,
    });

    renderInApp(
      <PortList kind="console" name="console-ports" blankSlate={<p>Add the first console port</p>} />,
      '/?filters=cabled:eq:Yes',
    );

    expect(await screen.findByText('No console ports found')).toBeInTheDocument();
    expect(screen.queryByText('Add the first console port')).not.toBeInTheDocument();
  });
});

describe('PortDetailLayout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    granted.permissions = new Set(['dcim:update', 'dcim:delete']);
    granted.isLoading = false;
  });

  it('shows edit and delete disabled while permissions load', async () => {
    granted.permissions = new Set();
    granted.isLoading = true;
    useItem.mockReturnValue({ item: port, isPending: false });

    renderInApp(
      <PortDetailLayout kind="console" portId={port.id}>
        <p>tab content</p>
      </PortDetailLayout>,
    );

    expect(await screen.findByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
  });

  it('leaves out edit and delete for a reader without those permissions', async () => {
    granted.permissions = new Set(['dcim:read', 'dcim:create']);
    useItem.mockReturnValue({ item: port, isPending: false });

    renderInApp(
      <PortDetailLayout kind="console" portId={port.id}>
        <p>tab content</p>
      </PortDetailLayout>,
    );

    expect(await screen.findByText('tab content')).toBeInTheDocument();
    expect(screen.queryByText('Edit')).not.toBeInTheDocument();
    expect(screen.queryByText('Delete')).not.toBeInTheDocument();
  });

  it('renders the header with the parent device, edit and delete actions', async () => {
    useItem.mockReturnValue({ item: port, isPending: false });

    renderInApp(
      <PortDetailLayout kind="console" portId={port.id}>
        <p>tab content</p>
      </PortDetailLayout>,
    );

    expect(await screen.findByText('leaf-01')).toBeInTheDocument();
    expect(screen.getByText('Console port')).toBeInTheDocument();
    expect(screen.getByText('tags editor')).toBeInTheDocument();
    expect(screen.getByText('Edit')).toBeInTheDocument();
    expect(screen.getByText('Delete')).toBeInTheDocument();
    expect(screen.getByText('tab content')).toBeInTheDocument();
  });

  it('says the port is missing and still mounts the child route when the read finds nothing', async () => {
    useItem.mockReturnValue({ item: null, isPending: false });

    renderInApp(
      <PortDetailLayout kind="console" portId={port.id}>
        <p>delete dialog</p>
      </PortDetailLayout>,
    );

    expect(await screen.findByText('Console port not found.')).toBeInTheDocument();
    expect(screen.getByText('delete dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('keeps the child route mounted under the skeleton while the read is pending', async () => {
    useItem.mockReturnValue({ item: null, isPending: true });

    const { container } = renderInApp(
      <PortDetailLayout kind="console" portId={port.id}>
        <p>delete dialog</p>
      </PortDetailLayout>,
    );

    expect(await screen.findByText('delete dialog')).toBeInTheDocument();
    expect(container.querySelectorAll('.animate-pulse')).toHaveLength(3);
    expect(screen.queryByText('Console port not found.')).not.toBeInTheDocument();
  });
});

describe('PortDetailOverview', () => {
  it('shows the port facts next to the connection card', async () => {
    useItem.mockReturnValue({ item: port, isPending: false });

    renderInApp(<PortDetailOverview kind="console" portId={port.id} />);

    expect(await screen.findByText('RJ-45')).toBeInTheDocument();
    expect(screen.getByText('115,200 bps')).toBeInTheDocument();
    expect(screen.getByText('Serial to leaf-01')).toBeInTheDocument();
    expect(screen.getByText('connection card')).toBeInTheDocument();
  });
});

describe('power port detail', () => {
  it('shows the draw and feed side on the port card', async () => {
    useItem.mockReturnValue({ item: psu, isPending: false });

    renderInApp(<PortDetailOverview kind="powerPort" portId={psu.id} />);

    expect(await screen.findByText('Maximum draw')).toBeInTheDocument();
    expect(screen.getByText('1,600 W')).toBeInTheDocument();
    expect(screen.getByText('Feed A')).toBeInTheDocument();
  });
});

describe('consolePortPanel', () => {
  it('lists the device, type, speed, connection and tags of the port', async () => {
    useItem.mockReturnValue({ item: port, isPending: false });
    renderInApp(<PortPanel kind="consolePort" id={port.id} onClose={vi.fn()} />);

    expect(await screen.findByText('CON-01')).toBeInTheDocument();
    expect(screen.getByText('leaf-01')).toBeInTheDocument();
    expect(screen.getByText('RJ-45')).toBeInTheDocument();
    expect(screen.getByText('cable cell')).toBeInTheDocument();
    expect(screen.getByText('oob')).toBeInTheDocument();
    expect(screen.getByText('Edit')).toBeInTheDocument();
  });

  it('says the port is not found when the read finds nothing', async () => {
    useItem.mockReturnValue({ item: null, isPending: false });
    renderInApp(<PortPanel kind="consolePort" id={port.id} onClose={vi.fn()} />);

    expect(await screen.findByText('Not found.')).toBeInTheDocument();
  });
});
