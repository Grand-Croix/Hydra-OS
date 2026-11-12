import type { z } from 'zod';

import type { HelloWorldConfigSchema } from './schemas';

declare module '@hydrahost/plugin-sdk' {
  interface PluginSettings {
    '@hydrahost/plugin-hello-world': z.input<typeof HelloWorldConfigSchema>;
  }
}
