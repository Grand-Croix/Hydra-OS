import {
  defineFrontendPluginsConfig,
  type FrontendPluginConfigEntry,
  type HydraosFrontendSlots,
} from '@hydrahost/plugin-sdk';
import { frontendManifests, frontendSlotKeys } from './optional-frontend.generated.js';

export interface FrontendRegistryEntry extends FrontendPluginConfigEntry {
  slots?: HydraosFrontendSlots;
}

// the generated array is already in sidebar order: rank, then id, from each package's hydraos key.
const frontendPluginsConfig: readonly FrontendRegistryEntry[] = defineFrontendPluginsConfig(
  frontendManifests.map((plugin): FrontendRegistryEntry => ({ plugin, slots: frontendSlotKeys[plugin.id] })),
);

export default frontendPluginsConfig;
