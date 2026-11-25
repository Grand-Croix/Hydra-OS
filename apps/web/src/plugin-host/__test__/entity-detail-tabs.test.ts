import type { EntityDetailTabsContribution } from '@hydrahost/plugin-sdk';
import { describe, expect, it } from 'vitest';

import {
  activePluginDetailTab,
  findPluginDetailTab,
  isPluginDetailPath,
  pluginDetailTabs,
  resolveActiveDetailTab,
} from '../entity-detail-tabs';

const Page = () => null;

function tab(overrides: Partial<EntityDetailTabsContribution> = {}): EntityDetailTabsContribution {
  return { entity: 'device', segment: 'power-graph', label: 'Power graph', component: Page, ...overrides };
}

const allowAll = () => true;

describe('pluginDetailTabs', () => {
  it('lists the tabs of one entity with the plugin path as the segment', () => {
    const entries = [
      { pluginId: 'power', contribution: tab() },
      { pluginId: 'zonal', contribution: tab({ entity: 'zone', segment: 'capacity', label: 'Capacity' }) },
      { pluginId: 'audit', contribution: tab({ segment: 'audit', label: 'Audit' }) },
    ];

    const tabs = pluginDetailTabs(entries, 'device', allowAll, false);

    expect(tabs.map(({ name, segment, pluginId }) => ({ name, segment, pluginId }))).toEqual([
      { name: 'Power graph', segment: 'plugin/power/power-graph', pluginId: 'power' },
      { name: 'Audit', segment: 'plugin/audit/audit', pluginId: 'audit' },
    ]);
  });

  it('leaves out a tab whose permission the member does not hold', () => {
    const entries = [
      { pluginId: 'power', contribution: tab({ requiredPermission: { resource: 'device', action: 'power-control' } }) },
      { pluginId: 'audit', contribution: tab({ segment: 'audit', label: 'Audit' }) },
    ];
    const can = (resource: string, action: string) => resource === 'device' && action === 'read';

    expect(pluginDetailTabs(entries, 'device', can, false).map((entry) => entry.pluginId)).toEqual(['audit']);
  });

  it('leaves out every gated tab while permissions load', () => {
    const entries = [
      { pluginId: 'power', contribution: tab({ requiredPermission: { resource: 'device', action: 'read' } }) },
      { pluginId: 'audit', contribution: tab({ segment: 'audit', label: 'Audit' }) },
    ];

    expect(pluginDetailTabs(entries, 'device', allowAll, true).map((entry) => entry.pluginId)).toEqual(['audit']);
  });

  it('drops a contribution with a segment that holds a slash', () => {
    const entries = [
      { pluginId: 'power', contribution: tab({ segment: 'graphs/power' }) },
      { pluginId: 'upper', contribution: tab({ segment: 'Power' }) },
      { pluginId: 'empty', contribution: tab({ segment: '' }) },
      { pluginId: 'raw', contribution: 'not a contribution' },
    ];

    expect(pluginDetailTabs(entries, 'device', allowAll, false)).toEqual([]);
  });

  it('drops a contribution whose component is not a component', () => {
    const entries = [
      { pluginId: 'power', contribution: { ...tab(), component: 'not a component' } },
      { pluginId: 'missing', contribution: { entity: 'device', segment: 'gone', label: 'Gone' } },
      { pluginId: 'audit', contribution: tab({ segment: 'audit', label: 'Audit' }) },
    ];

    expect(pluginDetailTabs(entries, 'device', allowAll, false).map((entry) => entry.pluginId)).toEqual(['audit']);
  });
});

describe('activePluginDetailTab', () => {
  it('finds the active plugin tab by the whole path', () => {
    const tabs = pluginDetailTabs(
      [
        { pluginId: 'power', contribution: tab() },
        { pluginId: 'audit', contribution: tab({ segment: 'audit', label: 'Audit' }) },
      ],
      'device',
      allowAll,
      false,
    );
    const base = '/dcim/servers/d-1';

    expect(activePluginDetailTab(`${base}/plugin/audit/audit`, base, tabs)?.pluginId).toBe('audit');
    expect(activePluginDetailTab(`${base}/plugin/power/power-graph/`, base, tabs)?.pluginId).toBe('power');
    expect(activePluginDetailTab(`${base}/plugin/power/other`, base, tabs)).toBeUndefined();
    expect(activePluginDetailTab(`${base}/networking`, base, tabs)).toBeUndefined();
    expect(activePluginDetailTab('/dcim/zones/z-1/plugin/audit/audit', base, tabs)).toBeUndefined();
  });
});

describe('findPluginDetailTab', () => {
  const entries = [{ pluginId: 'power', contribution: tab() }];

  it('finds the contribution of one plugin segment', () => {
    expect(findPluginDetailTab(entries, 'device', 'power', 'power-graph')).toBe(entries[0].contribution);
  });

  it('finds no tab for another entity', () => {
    expect(findPluginDetailTab(entries, 'zone', 'power', 'power-graph')).toBeUndefined();
    expect(findPluginDetailTab(entries, 'device', 'other', 'power-graph')).toBeUndefined();
    expect(findPluginDetailTab(entries, 'device', 'power', 'missing')).toBeUndefined();
  });
});

describe('resolveActiveDetailTab', () => {
  const base = '/dcim/servers/d-1';
  const hostTabs = [
    { name: 'Overview', segment: '' },
    { name: 'Networking', segment: 'networking' },
  ];
  const pluginTabs = pluginDetailTabs([{ pluginId: 'power', contribution: tab() }], 'device', allowAll, false);

  it('finds a host tab by its first segment', () => {
    expect(resolveActiveDetailTab(`${base}/networking`, base, hostTabs, pluginTabs)?.name).toBe('Networking');
  });

  it('finds the landing tab on the base path', () => {
    expect(resolveActiveDetailTab(base, base, hostTabs, pluginTabs)?.name).toBe('Overview');
    expect(resolveActiveDetailTab(`${base}/`, base, hostTabs, pluginTabs)?.name).toBe('Overview');
  });

  it('finds a plugin tab by its whole path', () => {
    expect(resolveActiveDetailTab(`${base}/plugin/power/power-graph`, base, hostTabs, pluginTabs)?.name).toBe(
      'Power graph',
    );
  });

  it('finds no tab for a plugin path that no tab matches', () => {
    expect(resolveActiveDetailTab(`${base}/plugin/power/other`, base, hostTabs, pluginTabs)).toBeUndefined();
    expect(resolveActiveDetailTab(`${base}/plugin/audit/audit`, base, hostTabs, pluginTabs)).toBeUndefined();
  });
});

describe('isPluginDetailPath', () => {
  const base = '/dcim/servers/d-1';

  it('is true only below the plugin segment of the base path', () => {
    expect(isPluginDetailPath(`${base}/plugin/power/power-graph`, base)).toBe(true);
    expect(isPluginDetailPath(`${base}/networking`, base)).toBe(false);
    expect(isPluginDetailPath(base, base)).toBe(false);
    expect(isPluginDetailPath('/dcim/zones/z-1/plugin/power/power-graph', base)).toBe(false);
  });
});
