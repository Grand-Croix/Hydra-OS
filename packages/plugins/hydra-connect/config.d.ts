import type { z } from 'zod';

import type { HydraConnectConfigSchema } from './schemas';

declare module '@hydrahost/plugin-sdk' {
  interface PluginSettings {
    '@hydrahost/plugin-hydra-connect': z.input<typeof HydraConnectConfigSchema>;
  }
}
