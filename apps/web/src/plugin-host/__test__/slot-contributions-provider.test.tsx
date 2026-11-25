import { useSlotContributions } from '@hydrahost/plugin-sdk/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PluginRegistry } from '../registry';

const state = vi.hoisted((): { registry: PluginRegistry } => ({
  registry: { slots: new Map(), routes: new Map(), publicRoutes: [] },
}));

vi.mock('@repo/auth/client', () => ({ useSession: () => ({ data: null }) }));
vi.mock('~/hooks/use-active-organization-id', () => ({ useActiveOrganizationId: () => undefined }));
vi.mock('@hydrahost/plugins-config/frontend', () => ({ default: [] }));
vi.mock('../registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../registry')>()),
  loadPluginRegistry: async () => state.registry,
}));

const { PluginRegistryProvider } = await import('../plugin-registry-provider');

function WidgetFills() {
  const fills = useSlotContributions('dashboard-widget');
  return <div>fills:{fills.map((entry) => entry.pluginId).join(',')}</div>;
}

function renderWidgetFills() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PluginRegistryProvider isCorePath={() => false}>
        <WidgetFills />
      </PluginRegistryProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  state.registry = { slots: new Map(), routes: new Map(), publicRoutes: [] };
});

describe('PluginRegistryProvider slot contributions', () => {
  it('serves the object contributions of a slot to useSlotContributions', async () => {
    state.registry.slots.set('dashboard-widget', [
      { pluginId: 'p1', contribution: { component: () => null } },
      { pluginId: 'p2', contribution: 'not an object' },
    ]);

    renderWidgetFills();

    expect(await screen.findByText('fills:p1')).toBeInTheDocument();
  });

  it('serves no entries for a slot without contributions', async () => {
    renderWidgetFills();

    expect(await screen.findByText('fills:')).toBeInTheDocument();
  });
});
