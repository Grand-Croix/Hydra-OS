import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('~/lib/api', () => ({ tsr: {} }));

import { useInterfaceFilters } from '../interface-filters';

function Probe() {
  return <pre data-testid="filters">{JSON.stringify(useInterfaceFilters())}</pre>;
}

async function filtersAt(url: string) {
  const rootRoute = createRootRoute({ component: Probe });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: [url] }) });
  render(<RouterProvider router={router} />);
  return JSON.parse((await screen.findByTestId('filters')).textContent ?? '{}');
}

describe('useInterfaceFilters', () => {
  it('reads the interface filters on top of the shared port ones', async () => {
    expect(
      await filtersAt(
        '/?kind=virtual&type=ETHERNET_400G&linkType=INFINIBAND&hasIp=true&mgmtOnly=false&fabric=east-west',
      ),
    ).toEqual({
      kind: 'virtual',
      type: 'ETHERNET_400G',
      linkType: 'INFINIBAND',
      hasIp: 'true',
      mgmtOnly: 'false',
      fabric: 'east-west',
    });
  });

  it('drops unknown kinds, types and link types', async () => {
    expect(await filtersAt('/?kind=wireless&type=RJ45&linkType=FIBRE')).toEqual({});
  });
});
