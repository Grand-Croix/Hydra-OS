import { fireEvent, render, screen } from '@testing-library/react';
import { Cable, EthernetPort, Server } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import { CableTracePath, CableTraceSummary } from '../cable-trace';
import { Chip, ChipButton } from '../link-chip';

const end = (device: string, port: string) => ({
  device: <Chip icon={Server} label={device} />,
  port: <Chip icon={EthernetPort} label={port} />,
});

describe('CableTraceSummary', () => {
  it('shows completion, segment count and length', () => {
    render(<CableTraceSummary complete segmentCount={2} length="1 m / 3.28 ft" />);
    expect(screen.getByText('Trace completed')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('1 m / 3.28 ft')).toBeInTheDocument();
  });

  it('marks an incomplete trace and an unknown length', () => {
    render(<CableTraceSummary complete={false} segmentCount={0} length={null} />);
    expect(screen.getByText('Incomplete')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});

describe('CableTracePath', () => {
  it('renders each segment and the patch-panel hop between them', () => {
    render(
      <CableTracePath
        segments={[
          {
            key: 'c1',
            near: end('gpu-01', 'eth0'),
            cable: <Chip icon={Cable} label="C-1" />,
            far: end('pp-a', 'front7'),
          },
          { key: 'c2', near: end('pp-a', 'rear'), cable: <Chip icon={Cable} label="C-2" />, far: null },
        ]}
        hops={[{ from: 'front7', to: 'rear', detail: 'position 7' }]}
      />,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('position 7')).toBeInTheDocument();
    expect(screen.getByText('Not terminated')).toBeInTheDocument();
  });

  it('explains an uncabled port', () => {
    render(<CableTracePath segments={[]} hops={[]} />);
    expect(screen.getByText('This port has no cable.')).toBeInTheDocument();
  });
});

describe('ChipButton', () => {
  it('runs its action on click', () => {
    const onClick = vi.fn();
    render(<ChipButton icon={Cable} label="C-1" onClick={onClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'C-1' }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});
