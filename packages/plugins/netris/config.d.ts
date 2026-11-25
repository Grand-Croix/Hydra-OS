import type { z } from 'zod';

import type { NetrisConfigSchema } from './schemas';

declare module '@hydrahost/plugin-sdk' {
  interface PluginSettings {
    '@hydrahost/plugin-netris': z.input<typeof NetrisConfigSchema>;
  }
}
