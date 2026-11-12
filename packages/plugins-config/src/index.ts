import { Logger } from '@nestjs/common';
import { createRequire } from 'node:module';

import { type AssembledRegistry, assemblePluginsConfig, staticallyDisabled } from './assemble.js';
import { pluginCandidates } from './candidates.js';
import { dependencyNames, discoverPackages } from './discover.js';
import { aliasForceBoss } from './edition-env.js';
import type { LoadedHydraosConfig } from './hydraos-config.js';
import { assertHubCopies } from './operator-root.js';
import { assertContractBindings as assertBindingTable, type ContractBindingTable } from './resolve-contracts.js';
import { SHARED_PACKAGES } from './shared.js';

export { ContractBindingError } from './resolve-contracts.js';
export type { BindingReason, ContractBindingRow, ContractBindingTable, ContractProblem } from './resolve-contracts.js';

const logger = new Logger('plugins-config');
const ownRequire = createRequire(import.meta.url);

// the alias sets the managed-edition variable, so the status names the variable that the operator set
const FORCE_BOSS_LABELS: ReadonlyMap<string, string> = new Map([
  ['HYDRAOS_PLUGIN_MANAGED_EDITION_ENABLED', 'HH_FORCE_BOSS'],
]);

export function loadPluginsConfig(
  requireFn: NodeJS.Require = ownRequire,
  options: { strict?: boolean } = {},
): AssembledRegistry {
  const env = aliasForceBoss(process.env);
  if (env !== process.env) {
    logger.warn(
      'HH_FORCE_BOSS is deprecated; use HYDRAOS_PLUGIN_MANAGED_EDITION_ENABLED=false and HYDRAOS_BASE_PRESET=',
    );
  }
  const { config, candidates } = pluginCandidates({ env, requireFn, logger });
  logLoadedConfig(config);
  const { root } = candidates;
  const packages = discoverPackages({
    ...candidates,
    staticallyDisabled: options.strict === true ? undefined : staticallyDisabled(config, env),
  });
  if (root !== undefined) {
    assertHubCopies(root, requireFn, SHARED_PACKAGES);
    logger.log(`operator root ${root.dir}: ${dependencyNames(root.packageJson).length} package(s)`);
  }
  return assemblePluginsConfig({
    packages,
    config,
    env,
    logger,
    ...(env === process.env ? {} : { overlayLabels: FORCE_BOSS_LABELS }),
  });
}

function logLoadedConfig(config: LoadedHydraosConfig): void {
  if (config.file !== undefined) logger.log(`loaded hydraos config ${config.file}`);
  const presets = config.chain
    .filter((layer) => layer.spec !== config.file)
    .map((layer) => `${layer.spec}${layer.version === undefined ? '' : `@${layer.version}`} (${layer.file})`);
  if (presets.length > 0) logger.log(`hydraos config presets: ${presets.join(', ')}`);
}

const registry = loadPluginsConfig();

export default registry.entries;
export const frontendKinds = registry.frontendKinds;
export const enabledFrontendPlugins = registry.enabledFrontendPlugins;
export const pluginStatus = registry.status;
export const contractBindings: ContractBindingTable = registry.contracts;

// boot calls this; an import-time throw would stop the scripts that load the registry
export function assertContractBindings(table: ContractBindingTable = contractBindings): void {
  assertBindingTable(table, logger);
}
