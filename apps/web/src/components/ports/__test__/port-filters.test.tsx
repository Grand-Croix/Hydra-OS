import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('~/lib/api', () => ({ tsr: {} }));

import { usePortFilters } from '../port-filters';

function Probe() {
  return <pre data-testid="filters">{JSON.stringify(usePortFilters())}</pre>;
}

async function filtersAt(url: string) {
  const rootRoute = createRootRoute({ component: Probe });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: [url] }) });
  render(<RouterProvider router={router} />);
  return JSON.parse((await screen.findByTestId('filters')).textContent ?? '{}');
}

describe('usePortFilters', () => {
  it('reads every port filter back from the URL', async () => {
    const zoneId = '11111111-1111-4111-8111-111111111111';
    const tagId = '22222222-2222-4222-8222-222222222222';

    expect(
      await filtersAt(`/?zoneId=${zoneId}&deviceRole=Switch&type=RJ45&cabled=true&connected=false&tagId=${tagId}`),
    ).toEqual({ zoneId, deviceRole: 'Switch', type: 'RJ45', cabled: 'true', connected: 'false', tagId: [tagId] });
  });

  it('drops values that are not a known role or a yes/no', async () => {
    expect(await filtersAt('/?deviceRole=Toaster&occupied=maybe')).toEqual({});
  });
});
