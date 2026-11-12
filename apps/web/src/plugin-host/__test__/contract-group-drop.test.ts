// proves the registry keeps only the binding holder in a grouped slot, keeps the other candidate's
// contributions to slots that no contract groups, and drops nothing for a hub that sends no bindings.
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { BindingRow } from '../contract-groups';

const hub = vi.hoisted(() => {
  const state: { bindings: BindingRow[] | undefined } = { bindings: undefined };
  return state;
});

const frontends = vi.hoisted(() => ({
  hubspot: vi.fn(async () => ({ slots: { 'inventory-page-extras': [{ component: () => null }] } })),
  salesforce: vi.fn(async () => ({
    slots: { 'inventory-page-extras': [{ component: () => null }], 'app-banner': [{ component: () => null }] },
  })),
}));

vi.mock('@repo/api-client', () => ({
  createApiClient: () => ({
    getEnabledPlugins: async () => ({
      status: 200,
      body: {
        pluginIds: ['hubspot-leads', 'salesforce-leads'],
        frontendKinds: { 'hubspot-leads': 'bundled', 'salesforce-leads': 'bundled' },
        ...(hub.bindings === undefined ? {} : { bindings: hub.bindings }),
      },
    }),
    getPluginHostContext: async () => ({ status: 200, body: { isInstanceOperator: false } }),
  }),
}));

vi.mock('@hydrahost/plugins-config/frontend', () => ({
  default: [
    { plugin: { id: 'hubspot-leads', version: '0.1.0', frontend: frontends.hubspot } },
    { plugin: { id: 'salesforce-leads', version: '0.1.0', frontend: frontends.salesforce } },
  ],
}));

const { loadPluginRegistry } = await import('../registry');
const noCorePath = () => false;

describe('loadPluginRegistry contract groups', () => {
  beforeEach(() => {
    hub.bindings = [
      {
        contract: 'hydraos/lead-capture/v1',
        provider: 'hubspot-leads',
        candidates: ['hubspot-leads', 'salesforce-leads'],
        slots: ['inventory-page-extras'],
      },
    ];
  });

  it('keeps only the binding holder in a grouped slot and keeps the other candidate in its other slots', async () => {
    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.slots.get('inventory-page-extras')?.map(({ pluginId }) => pluginId)).toEqual(['hubspot-leads']);
    expect(registry.slots.get('app-banner')?.map(({ pluginId }) => pluginId)).toEqual(['salesforce-leads']);
  });

  it('keeps every contribution when the hub sends no bindings', async () => {
    hub.bindings = undefined;

    const registry = await loadPluginRegistry(noCorePath);

    expect(registry.slots.get('inventory-page-extras')?.map(({ pluginId }) => pluginId)).toEqual([
      'hubspot-leads',
      'salesforce-leads',
    ]);
  });
});
