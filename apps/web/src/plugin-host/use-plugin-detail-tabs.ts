import type { DetailTabEntity } from '@hydrahost/plugin-sdk';

import { usePermissions } from '~/hooks/use-permissions';

import { pluginDetailTabs, type PluginDetailTab } from './entity-detail-tabs';
import { usePluginRegistry } from './plugin-registry-provider';

export function usePluginDetailTabs(entity: DetailTabEntity): PluginDetailTab[] {
  const registry = usePluginRegistry();
  const { can, isLoading } = usePermissions();
  return pluginDetailTabs(registry.slots.get('entity-detail-tabs') ?? [], entity, can, isLoading);
}
