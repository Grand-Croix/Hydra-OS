import type { DeploymentSlotProps } from '@hydrahost/plugin-sdk';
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

function Probe({ deploymentId, organizationId, deviceName, status }: DeploymentSlotProps) {
  return (
    <div>
      probe:{deploymentId}:{organizationId}:{deviceName}:{String(status)}
    </div>
  );
}

afterEach(() => {
  registry.slots.clear();
});

describe('PluginSlot deployment slots', () => {
  it('renders deployment-header-actions contributions with props', () => {
    registry.slots.set('deployment-header-actions', [{ pluginId: 'p1', contribution: { component: Probe } }]);

    render(
      <PluginSlot
        name="deployment-header-actions"
        deploymentId="d-1"
        organizationId="org-1"
        deviceName="node-a"
        status="provisioned"
      />,
    );

    expect(screen.getByText('probe:d-1:org-1:node-a:provisioned')).toBeInTheDocument();
  });

  it('renders deployment-overview-cards contributions and passes a null status', () => {
    registry.slots.set('deployment-overview-cards', [{ pluginId: 'p1', contribution: { component: Probe } }]);

    render(
      <PluginSlot
        name="deployment-overview-cards"
        deploymentId="d-2"
        organizationId="org-2"
        deviceName="node-b"
        status={null}
      />,
    );

    expect(screen.getByText('probe:d-2:org-2:node-b:null')).toBeInTheDocument();
  });

  it('renders nothing when no plugin contributes', () => {
    const { container } = render(
      <PluginSlot
        name="deployment-overview-cards"
        deploymentId="d-3"
        organizationId="org-3"
        deviceName="node-c"
        status={null}
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
