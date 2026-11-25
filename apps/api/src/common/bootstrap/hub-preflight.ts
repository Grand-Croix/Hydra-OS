import pluginsConfig, {
  assertCapabilityGrants,
  assertContractBindings,
  capabilityGrants,
  contractBindings,
} from '@hydrahost/plugins-config';

import { applyEnabledPluginMigrations } from './plugin-migrations';

export interface HubPreflightOptions {
  applyPluginMigrations: boolean;
}

export async function runHubPreflight(options: HubPreflightOptions): Promise<void> {
  assertContractBindings(contractBindings);
  assertCapabilityGrants(capabilityGrants);
  // before Nest builds any module: a plugin hook, onModuleInit included, may read the plugin's own tables.
  if (options.applyPluginMigrations) await applyEnabledPluginMigrations(pluginsConfig);
}
