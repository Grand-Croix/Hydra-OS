import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SummaryRow } from '../detail-section';
import { TagChip, TagChipButton } from '../tag-chip';

window.scrollTo = vi.fn();

describe('TagChip', () => {
  it('links to the tag page with its name and color bar', async () => {
    const rootRoute = createRootRoute({
      component: () => <TagChip to="/tags/$id" params={{ id: 't1' }} name="Cabling Red" color="ff0000" />,
    });
    const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
    render(<RouterProvider router={router} />);

    const link = await screen.findByRole('link', { name: /Cabling Red/ });
    expect(link).toHaveAttribute('href', '/tags/t1');
    expect(link).toHaveStyle({ borderLeftColor: '#ff0000' });
  });

  it('stays a chip inside a summary row', async () => {
    const rootRoute = createRootRoute({
      component: () => (
        <SummaryRow label="Tags">
          <TagChip to="/tags/$id" params={{ id: 't1' }} name="Cabling Red" color="ff0000" />
        </SummaryRow>
      ),
    });
    const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
    render(<RouterProvider router={router} />);

    const link = await screen.findByRole('link', { name: /Cabling Red/ });
    expect(link).toHaveClass('border');
    expect(link.querySelector('svg')).not.toBeNull();
  });
});

describe('TagChipButton', () => {
  it('exposes the full name as a hover title so a truncated tag stays readable', () => {
    const long = 'customer-acme-rack-42-row-b-cabling-audit-pending-replacement (global)';
    render(<TagChipButton name={long} state="assigned" onClick={vi.fn()} />);

    expect(screen.getByText(long)).toHaveAttribute('title', long);
    expect(screen.getByRole('button', { name: `Remove tag ${long}` })).toBeInTheDocument();
  });
});
