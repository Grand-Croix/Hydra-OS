import type { AppHeaderActionsSlotProps } from '@hydrahost/plugin-sdk';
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

function Probe({ view, organizationId }: AppHeaderActionsSlotProps) {
  return (
    <div>
      probe:{view}:{organizationId}
    </div>
  );
}

afterEach(() => {
  registry.slots.clear();
});

describe('PluginSlot app-header-actions', () => {
  it('renders a contribution with the view and the organization id', () => {
    registry.slots.set('app-header-actions', [{ pluginId: 'p1', contribution: { component: Probe } }]);

    render(<PluginSlot name="app-header-actions" view="operator" organizationId="org-1" />);

    expect(screen.getByText('probe:operator:org-1')).toBeInTheDocument();
  });

  it('renders nothing when no plugin contributes', () => {
    const { container } = render(<PluginSlot name="app-header-actions" view="tenant" organizationId="org-2" />);

    expect(container).toBeEmptyDOMElement();
  });
});
