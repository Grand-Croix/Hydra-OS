import type { z } from 'zod';

import type { RadarGeocodingConfigSchema } from './schemas';

declare module '@hydrahost/plugin-sdk' {
  interface PluginSettings {
    '@hydrahost/plugin-radar-geocoding': z.input<typeof RadarGeocodingConfigSchema>;
  }
}
