import type { DcimCable, DcimCableEnd } from '@repo/api-client';
import { cableFlags, CableStatusBadge } from '@repo/domain-ui/components/cable-badges';
import { cableLengthLabel, cableTypeLabel } from '@repo/utils';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CableEndCell } from '../cable-cells';

window.scrollTo = vi.fn();

const end: DcimCableEnd = {
  port: { id: 'if-1', name: 'eth0', type: 'INTERFACE' },
  device: { id: 'd-1', name: 'gpu-01', role: 'Server' },
  circuit: null,
  rack: null,
  zone: { id: 'z-1', name: 'Lab' },
};

const cable: DcimCable = {
  id: '6f1c2a90-0000-4000-8000-000000000000',
  type: 'MMF_OM4',
  status: 'CONNECTED',
  label: null,
  color: null,
  length: 3,
  lengthUnit: 'METERS',
  description: null,
  cableDetails: null,
  aTermination: end,
  bTermination: end,
  terminationCount: 2,
  typeMismatch: false,
  tags: [],
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

function renderInRouter(node: ReactNode) {
  const rootRoute = createRootRoute({ component: () => node });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
  return render(<RouterProvider router={router} />);
}

describe('cable cells', () => {
  it('renders the device and port of a terminated end as links', async () => {
    renderInRouter(<CableEndCell end={end} />);
    expect(await screen.findByRole('link', { name: /gpu-01/ })).toHaveAttribute('href', '/dcim/servers/d-1');
    expect(screen.getByRole('link', { name: /eth0/ })).toHaveAttribute('href', '/dcim/interfaces/if-1');
  });

  it('shows a circuit side as its circuit link and an unlinked side chip', async () => {
    renderInRouter(
      <CableEndCell
        end={{
          port: { id: 'ct-1', name: 'Side A', type: 'CIRCUIT_TERMINATION' },
          device: null,
          circuit: { id: 'circuit-1', cid: 'CID-100', termSide: 'A' },
          rack: null,
          zone: null,
        }}
      />,
    );
    expect(await screen.findByRole('link', { name: /CID-100/ })).toHaveAttribute(
      'href',
      '/circuits/circuits/circuit-1',
    );
    expect(screen.getByText('Side A')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Side A/ })).toBeNull();
  });

  it('marks a side without a termination', async () => {
    renderInRouter(<CableEndCell end={null} />);
    expect(await screen.findByText('Not terminated')).toBeInTheDocument();
  });

  it('labels a connected cable and formats type and length', async () => {
    renderInRouter(<CableStatusBadge status="CONNECTED" />);
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(cableTypeLabel('MMF_OM4')).toBe('MMF OM4');
    expect(cableLengthLabel(cable)).toBe('3 m');
    expect(cableLengthLabel({ length: null, lengthUnit: null })).toBeNull();
  });

  it('flags a one-ended cable and a type mismatch, and nothing on a clean cable', async () => {
    expect(cableFlags(cable)).toBeNull();
    renderInRouter(<>{cableFlags({ ...cable, bTermination: null, typeMismatch: true })}</>);
    expect(await screen.findByText('One-ended cable')).toBeInTheDocument();
    expect(screen.getByText('Type mismatch')).toBeInTheDocument();
  });
});
