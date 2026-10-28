import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TagChip } from '../tag-chip';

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
});
