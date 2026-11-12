import type { z } from 'zod';

import type { NetbirdZoneAccessConfigSchema } from './schemas';

declare module '@hydrahost/plugin-sdk' {
  interface PluginSettings {
    '@hydrahost/plugin-netbird-zone-access': z.input<typeof NetbirdZoneAccessConfigSchema>;
  }
}
