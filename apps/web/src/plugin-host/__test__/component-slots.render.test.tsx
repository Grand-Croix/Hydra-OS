import type { AppBannerSlotProps } from '@hydrahost/plugin-sdk';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PluginRegistry } from '../registry';

const registry: PluginRegistry = {
  slots: new Map(),
  routes: new Map(),
  publicRoutes: [],
};

vi.mock('../plugin-registry-provider', () => ({
  usePluginRegistry: () => registry,
}));

const { PluginSlot } = await import('../plugin-slot');

function WidgetProbe({ pluginId }: { pluginId: string }) {
  return <div>widget:{pluginId}</div>;
}

function BannerProbe(props: AppBannerSlotProps) {
  return <div>banner:{Object.keys(props).sort().join(',')}</div>;
}

afterEach(() => {
  registry.slots.clear();
  vi.restoreAllMocks();
});

describe('PluginSlot component slots', () => {
  it('passes the plugin id to a slot whose props declare it', () => {
    registry.slots.set('dashboard-widget', [{ pluginId: 'p1', contribution: { component: WidgetProbe } }]);

    render(<PluginSlot name="dashboard-widget" />);

    expect(screen.getByText('widget:p1')).toBeInTheDocument();
  });

  it('passes only the slot props to a slot whose props have no plugin id', () => {
    registry.slots.set('app-banner', [{ pluginId: 'p1', contribution: { component: BannerProbe } }]);

    render(<PluginSlot name="app-banner" pathname="/deployments" organizationId="org-1" />);

    expect(screen.getByText('banner:organizationId,pathname')).toBeInTheDocument();
  });

  it('shows the error box for a contribution with no component and renders the others', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    registry.slots.set('dashboard-widget', [
      { pluginId: 'broken', contribution: { label: 'No component' } },
      { pluginId: 'p2', contribution: { component: WidgetProbe } },
    ]);

    render(<PluginSlot name="dashboard-widget" />);

    expect(screen.getByText(/failed to render/)).toBeInTheDocument();
    expect(screen.getByText('widget:p2')).toBeInTheDocument();
  });
});
