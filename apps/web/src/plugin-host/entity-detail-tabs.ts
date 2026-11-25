import type { DetailTabEntity, EntityDetailTabsContribution } from '@hydrahost/plugin-sdk';
import { activeTab, pathAfterBase, type ServerTab } from '@repo/domain-ui/hooks/server-tabs';
import { isRecord } from '@repo/utils';

import { contributionAllowed } from './contribution-permission';
import { isSlotComponent } from './slot-component';

export interface PluginDetailTab extends ServerTab {
  pluginId: string;
  contribution: EntityDetailTabsContribution;
}

type Entries = ReadonlyArray<{ pluginId: string; contribution: unknown }>;

const SEGMENT = /^[a-z0-9-]+$/;

function isEntityDetailTabsContribution(contribution: unknown): contribution is EntityDetailTabsContribution {
  return (
    isRecord(contribution) &&
    (contribution.entity === 'device' || contribution.entity === 'zone') &&
    typeof contribution.segment === 'string' &&
    SEGMENT.test(contribution.segment) &&
    typeof contribution.label === 'string' &&
    isSlotComponent(contribution.component)
  );
}

export function pluginDetailTabs(
  entries: Entries,
  entity: DetailTabEntity,
  can: (resource: string, action: string) => boolean,
  isLoadingPermissions: boolean,
): PluginDetailTab[] {
  const tabs: PluginDetailTab[] = [];
  for (const { pluginId, contribution } of entries) {
    if (!isEntityDetailTabsContribution(contribution) || contribution.entity !== entity) continue;
    if (!contributionAllowed(contribution.requiredPermission, can, isLoadingPermissions)) continue;
    tabs.push({
      name: contribution.label,
      segment: `plugin/${pluginId}/${contribution.segment}`,
      pluginId,
      contribution,
    });
  }
  return tabs;
}

export function findPluginDetailTab(
  entries: Entries,
  entity: DetailTabEntity,
  pluginId: string,
  segment: string,
): EntityDetailTabsContribution | undefined {
  for (const entry of entries) {
    const { contribution } = entry;
    if (
      entry.pluginId === pluginId &&
      isEntityDetailTabsContribution(contribution) &&
      contribution.entity === entity &&
      contribution.segment === segment
    ) {
      return contribution;
    }
  }
  return undefined;
}

export function isPluginDetailPath(pathname: string, basePath: string): boolean {
  return pathAfterBase(pathname, basePath)?.startsWith('plugin/') ?? false;
}

// activeTab reads the first path segment only, and a plugin tab segment spans three
export function activePluginDetailTab(
  pathname: string,
  basePath: string,
  tabs: readonly PluginDetailTab[],
): PluginDetailTab | undefined {
  const rest = pathAfterBase(pathname, basePath);
  return rest === undefined ? undefined : tabs.find((tab) => tab.segment === rest);
}

export function resolveActiveDetailTab(
  pathname: string,
  basePath: string,
  hostTabs: readonly ServerTab[],
  pluginTabs: readonly PluginDetailTab[],
): ServerTab | undefined {
  return activeTab(pathname, basePath, hostTabs) ?? activePluginDetailTab(pathname, basePath, pluginTabs);
}
