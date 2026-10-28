import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MetadataCard } from '../metadata-card';

const props = {
  id: 'a1b2c3d4-0000-4000-8000-000000000001',
  createdAt: '2026-03-18T12:00:00.000Z',
  updatedAt: '2026-09-01T12:00:00.000Z',
};

describe('MetadataCard', () => {
  it('starts collapsed and expands on the header click', () => {
    render(<MetadataCard {...props} />);
    const trigger = screen.getByRole('button', { name: /metadata/i });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(props.id)).toBeInTheDocument();
  });

  it('lists related ids and formatted timestamps', () => {
    render(<MetadataCard {...props} related={[{ label: 'Zone', id: 'zone-uuid-1' }]} />);
    fireEvent.click(screen.getByRole('button', { name: /metadata/i }));
    expect(screen.getByText('Zone')).toBeInTheDocument();
    expect(screen.getByText('zone-uuid-1')).toBeInTheDocument();
    expect(screen.getByText(/Mar 18, 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Sep 1, 2026/)).toBeInTheDocument();
  });

  it('adds a decommissioned row when asked', () => {
    render(<MetadataCard {...props} deletedAt="2026-09-20T12:00:00.000Z" />);
    fireEvent.click(screen.getByRole('button', { name: /metadata/i }));
    expect(screen.getByText('Decommissioned')).toBeInTheDocument();
    expect(screen.getByText(/Sep 20, 2026/)).toBeInTheDocument();
  });

  it('shows the decommissioned row as an em dash while the record is live', () => {
    render(<MetadataCard {...props} deletedAt={null} />);
    fireEvent.click(screen.getByRole('button', { name: /metadata/i }));
    expect(screen.getByText('Decommissioned')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('shows an em dash for a null related id', () => {
    render(<MetadataCard {...props} related={[{ label: 'Rear port', id: null }]} />);
    fireEvent.click(screen.getByRole('button', { name: /metadata/i }));
    expect(screen.getByText('Rear port')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});
