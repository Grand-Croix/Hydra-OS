import { describe, expect, it } from 'vitest';

import * as pluginSdk from '../index';

describe('the root entry point registries', () => {
  it('exports none of the registries that contracts replace', () => {
    expect('ClusterProviderRegistry' in pluginSdk).toBe(false);
    expect('EastWestProviderRegistry' in pluginSdk).toBe(false);
    expect('EmailTransportRegistry' in pluginSdk).toBe(false);
  });

  it('keeps the inventory visibility filter registry and the enabled plugin ids token', () => {
    expect('InventoryVisibilityFilterRegistry' in pluginSdk).toBe(true);
    expect('PLUGIN_ENABLED_IDS' in pluginSdk).toBe(true);
  });
});
