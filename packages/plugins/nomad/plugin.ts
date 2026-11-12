import { definePlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';
import { pluginManifest } from './manifest';
import { NomadConfigSchema } from './schemas';

export const nomadManifest = definePlugin({
  ...pluginManifest,
  backendModule: () => import('./backend'),
  contract: contractFragment,
  configSchema: NomadConfigSchema,
});

export default nomadManifest;
