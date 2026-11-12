import type { SlotRegionProps } from '@hydrahost/plugin-sdk';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PluginRegistry } from '../registry';

const registry: PluginRegistry = {
  slots: new Map(),
  regions: new Map(),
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

function DashboardRegion({ pluginId, contributions }: SlotRegionProps<'dashboard-widget'>) {
  return (
    <div>
      region:{pluginId}:{contributions.map((entry) => entry.pluginId).join(',')}
    </div>
  );
}

function BannerRegion(props: SlotRegionProps<'app-banner'>) {
  return <div>banner-region:{Object.keys(props).sort().join(',')}</div>;
}

afterEach(() => {
  registry.slots.clear();
  registry.regions?.clear();
});

describe('PluginSlot replaced core slots', () => {
  it('renders the region of the replacing plugin with the contributions of the other plugins', () => {
    registry.slots.set('dashboard-widget', [
      { pluginId: 'dash-owner', contribution: { component: WidgetProbe } },
      { pluginId: 'widget-maker', contribution: { component: WidgetProbe } },
    ]);
    registry.regions?.set('dashboard-widget', { pluginId: 'dash-owner', region: DashboardRegion });

    render(<PluginSlot name="dashboard-widget" />);

    expect(screen.getByText('region:dash-owner:widget-maker')).toBeInTheDocument();
    expect(screen.queryByText('widget:widget-maker')).toBeNull();
  });

  it('passes the host props of the slot to the region', () => {
    registry.regions?.set('app-banner', { pluginId: 'banner-owner', region: BannerRegion });

    render(<PluginSlot name="app-banner" pathname="/dashboard" organizationId="org-1" />);

    expect(screen.getByText('banner-region:contributions,organizationId,pathname,pluginId')).toBeInTheDocument();
  });
});
