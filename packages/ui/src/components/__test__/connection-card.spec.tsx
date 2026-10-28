import { fireEvent, render, screen } from '@testing-library/react';
import { Cable, EthernetPort, Server } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import { ConnectionCard, ConnectionCell, ConnectionPathBadge } from '../connection-card';
import { Chip } from '../link-chip';

const cable = <Chip icon={Cable} label="C-42" />;
const device = <Chip icon={Server} label="leaf-01" />;
const port = <Chip icon={EthernetPort} label="swp1" />;

describe('ConnectionPathBadge', () => {
  it.each([
    ['complete', 'Complete'],
    ['farEndMissing', 'Far end missing'],
    ['notCabled', 'Not cabled'],
  ] as const)('labels %s as %s', (status, label) => {
    render(<ConnectionPathBadge status={status} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });
});

describe('ConnectionCard', () => {
  it('shows cable, far end and status for a complete path', () => {
    render(<ConnectionCard pathStatus="complete" cableStatus="CONNECTED" cable={cable} device={device} port={port} />);

    expect(screen.getByText('Connection')).toBeInTheDocument();
    expect(screen.getByText('C-42')).toBeInTheDocument();
    expect(screen.getByText('leaf-01')).toBeInTheDocument();
    expect(screen.getByText('swp1')).toBeInTheDocument();
    expect(screen.getByText('Complete')).toBeInTheDocument();
  });

  it('shows the cable but an empty far end when the far end is missing', () => {
    render(<ConnectionCard pathStatus="farEndMissing" cableStatus="PLANNED" cable={cable} />);

    expect(screen.getByText('C-42')).toBeInTheDocument();
    expect(screen.getByText('Far end missing')).toBeInTheDocument();
    expect(screen.getByText('Planned')).toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(1);
    expect(screen.queryByText('Complete')).toBeNull();
    expect(screen.queryByText('Connected')).toBeNull();
  });

  it('renders dashes when not cabled', () => {
    render(<ConnectionCard pathStatus="notCabled" />);

    expect(screen.getByText('Not cabled')).toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(2);
  });

  it('renders the mark-connected switch only when given and forwards toggles', () => {
    const onCheckedChange = vi.fn();
    const { rerender } = render(<ConnectionCard pathStatus="notCabled" />);
    expect(screen.queryByRole('switch')).toBeNull();

    rerender(<ConnectionCard pathStatus="notCabled" markConnected={{ checked: false, onCheckedChange }} />);
    fireEvent.click(screen.getByRole('switch'));

    expect(onCheckedChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('places actions and trace slots', () => {
    render(<ConnectionCard pathStatus="notCabled" actions={<button>Connect</button>} trace={<button>Trace</button>} />);

    expect(screen.getByRole('button', { name: 'Connect' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trace' })).toBeInTheDocument();
  });
});

describe('ConnectionCell', () => {
  it('renders cable and far end inline for a complete path', () => {
    render(<ConnectionCell pathStatus="complete" cable={cable} device={device} port={port} />);

    expect(screen.getByText('C-42')).toBeInTheDocument();
    expect(screen.getByText('leaf-01')).toBeInTheDocument();
    expect(screen.getByText('swp1')).toBeInTheDocument();
  });

  it('flags a one-ended cable', () => {
    render(<ConnectionCell pathStatus="farEndMissing" cable={cable} />);

    expect(screen.getByText('C-42')).toBeInTheDocument();
    expect(screen.getByText('far end missing')).toBeInTheDocument();
  });

  it('renders the em dash when not cabled', () => {
    render(<ConnectionCell pathStatus="notCabled" />);

    expect(screen.getByText('—')).toBeInTheDocument();
  });
});
