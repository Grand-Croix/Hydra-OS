import { definePlugin } from '@hydrahost/plugin-sdk';

import { pluginManifest } from './manifest';
import { BridgeHelloWorldConfigSchema } from './schemas';

export const bridgeHelloWorldManifest = definePlugin({
  ...pluginManifest,
  bridgeModule: () => import('./backend'),
  configSchema: BridgeHelloWorldConfigSchema,
});

export default bridgeHelloWorldManifest;
