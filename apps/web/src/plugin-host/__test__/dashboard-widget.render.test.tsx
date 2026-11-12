// the dashboard-widget slot frames each contribution in a card, titled with its label when one is set.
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

function Probe({ pluginId }: { pluginId: string }) {
  return <div>probe:{pluginId}</div>;
}

afterEach(() => {
  registry.slots.clear();
});

describe('PluginSlot dashboard-widget slot', () => {
  it('frames each widget in a card titled with its label', () => {
    registry.slots.set('dashboard-widget', [{ pluginId: 'p1', contribution: { component: Probe, label: 'Greetings' } }]);

    const { container } = render(<PluginSlot name="dashboard-widget" />);

    expect(screen.getByText('Greetings')).toBeInTheDocument();
    expect(screen.getByText('probe:p1')).toBeInTheDocument();
    expect(container.querySelector('[data-slot="card"][data-plugin-id="p1"]')).not.toBeNull();
  });

  it('frames a widget without a label in a card with no title', () => {
    registry.slots.set('dashboard-widget', [{ pluginId: 'p2', contribution: { component: Probe } }]);

    const { container } = render(<PluginSlot name="dashboard-widget" />);

    expect(screen.getByText('probe:p2')).toBeInTheDocument();
    expect(container.querySelector('[data-slot="card"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="card-title"]')).toBeNull();
  });

  it('renders nothing when no plugin contributes', () => {
    const { container } = render(<PluginSlot name="dashboard-widget" />);

    expect(container).toBeEmptyDOMElement();
  });
});
