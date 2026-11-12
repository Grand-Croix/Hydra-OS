import type { z } from 'zod';

import type { BridgeHelloWorldConfigSchema } from './schemas';

declare module '@hydrahost/plugin-sdk' {
  interface PluginSettings {
    '@hydrahost/bridge-plugin-hello-world': z.input<typeof BridgeHelloWorldConfigSchema>;
  }
}
