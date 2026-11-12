import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MetadataFacts } from '../metadata-facts';

const props = {
  id: 'a1b2c3d4-0000-4000-8000-000000000001',
  createdAt: '2026-03-18T12:00:00.000Z',
  updatedAt: '2026-09-01T12:00:00.000Z',
};

describe('MetadataFacts', () => {
  it('shows the record id without a toggle', () => {
    render(<MetadataFacts {...props} />);
    expect(screen.queryByRole('button', { name: /metadata/i })).not.toBeInTheDocument();
    expect(screen.getByText(props.id)).toBeInTheDocument();
  });

  it('lists related ids and formatted timestamps', () => {
    render(<MetadataFacts {...props} related={[{ label: 'Zone', id: 'zone-uuid-1' }]} />);
    expect(screen.getByText('Zone')).toBeInTheDocument();
    expect(screen.getByText('zone-uuid-1')).toBeInTheDocument();
    expect(screen.getByText(/Mar 18, 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Sep 1, 2026/)).toBeInTheDocument();
  });

  it('adds a decommissioned row when asked', () => {
    render(<MetadataFacts {...props} deletedAt="2026-09-20T12:00:00.000Z" />);
    expect(screen.getByText('Decommissioned')).toBeInTheDocument();
    expect(screen.getByText(/Sep 20, 2026/)).toBeInTheDocument();
  });

  it('shows the decommissioned row as an em dash while the record is live', () => {
    render(<MetadataFacts {...props} deletedAt={null} />);
    expect(screen.getByText('Decommissioned')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('shows an em dash for a null related id', () => {
    render(<MetadataFacts {...props} related={[{ label: 'Rear port', id: null }]} />);
    expect(screen.getByText('Rear port')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('shows an em dash for a record never updated', () => {
    render(<MetadataFacts {...props} updatedAt={null} />);
    expect(screen.getByText('Updated').nextSibling).toHaveTextContent('—');
  });
});
