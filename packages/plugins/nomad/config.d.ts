import type { z } from 'zod';

import type { NomadConfigSchema } from './schemas';

declare module '@hydrahost/plugin-sdk' {
  interface PluginSettings {
    '@hydrahost/plugin-nomad': z.input<typeof NomadConfigSchema>;
  }
}
