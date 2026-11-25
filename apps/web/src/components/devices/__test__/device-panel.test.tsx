import type { ZoneControllerResponse } from '@repo/api-client';
import { EntityPanelSheet } from '@repo/ui/components/entity-panel';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const ZCTRL = {
  id: 'zctrl-1',
  name: 'zctrl-0001',
  status: 'ACTIVE',
  type: 'Core',
  online: true,
  is_leader: true,
  serial: 'SN1',
  counts: { interfaces: 2, cables: 1 },
  tags: [],
} as unknown as ZoneControllerResponse;

vi.mock('../device-tab-sources', () => ({
  ZCTRL_TAB_SOURCE: { useItem: () => ({ item: ZCTRL, isPending: false }) },
  SERVER_TAB_SOURCE: {},
}));
vi.mock('../device-chips', () => ({ DeviceLocationPath: () => null, DeviceModelChip: () => null }));
vi.mock('~/components/summary-chips', () => ({ AddressChip: () => null }));
vi.mock('@repo/domain-ui/components/tag-chips', () => ({ TagChips: () => null }));

import { zctrlPanel } from '../device-panel';

window.scrollTo = vi.fn();

async function renderPanel() {
  const Panel = zctrlPanel;
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <EntityPanelSheet open onOpenChange={() => {}}>
          <Panel id="zctrl-1" onClose={() => {}} />
        </EntityPanelSheet>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByText('Presence');
}

describe('zone controller side panel', () => {
  it('names the stored Bridge role Zone Controller in the section heading and the Role badge', async () => {
    await renderPanel();
    expect(screen.getByText('Zone Controller', { selector: 'h3, h2, h4, div, span' })).toBeTruthy();
    expect(screen.getByText('Zone Controller · Core')).toBeTruthy();
    expect(screen.queryByText(/Bridge/)).toBeNull();
  });
});
