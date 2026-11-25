import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { Warehouse } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import { Chip, ChipsAsText, LinkChip } from '../link-chip';

window.scrollTo = vi.fn();

describe('LinkChip', () => {
  it('links to the target with icon, label and secondary text', async () => {
    const rootRoute = createRootRoute({
      component: () => (
        <LinkChip to="/zones/$id" params={{ id: 'z1' }} icon={Warehouse} label="us-east" secondary="U12" />
      ),
    });
    const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
    render(<RouterProvider router={router} />);

    const link = await screen.findByRole('link', { name: /us-east/ });
    expect(link).toHaveAttribute('href', '/zones/z1');
    expect(link).toHaveTextContent('U12');
    expect(link.querySelector('svg')).not.toBeNull();
  });
});

describe('Chip', () => {
  it('renders a non-link chip', () => {
    render(<Chip icon={Warehouse} label="us-east" />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('us-east')).toBeInTheDocument();
  });
});

describe('ChipsAsText', () => {
  it('renders a chip as plain text', () => {
    render(
      <ChipsAsText>
        <Chip icon={Warehouse} label="us-east" />
      </ChipsAsText>,
    );
    const label = screen.getByText('us-east');
    expect(label.closest('span.border')).toBeNull();
    expect(document.querySelector('svg')).toBeNull();
  });
});
