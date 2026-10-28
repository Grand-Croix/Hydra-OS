import type { OrganizationSettingsExtrasSlotProps } from '@hydrahost/plugin-sdk';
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

function Probe({ organizationId }: OrganizationSettingsExtrasSlotProps) {
  return <div>probe:{organizationId}</div>;
}

afterEach(() => {
  registry.slots.clear();
});

describe('PluginSlot organization-settings-extras slot', () => {
  it('renders contributions with the organization id', () => {
    registry.slots.set('organization-settings-extras', [{ pluginId: 'p1', contribution: { component: Probe } }]);

    render(<PluginSlot name="organization-settings-extras" organizationId="org-1" />);

    expect(screen.getByText('probe:org-1')).toBeInTheDocument();
  });

  it('renders nothing when no plugin contributes', () => {
    const { container } = render(<PluginSlot name="organization-settings-extras" organizationId="org-2" />);

    expect(container).toBeEmptyDOMElement();
  });
});
