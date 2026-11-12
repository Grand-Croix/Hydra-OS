import { definePlugin } from '@hydrahost/plugin-sdk';

import { pluginManifest } from './manifest';
import { RadarGeocodingConfigSchema } from './schemas';

// No owned Postgres schema/migrations (proxy-only). Must never reference frontend code so apps/web doesn't pull NestJS.
export const radarGeocodingManifest = definePlugin({
  ...pluginManifest,
  backendModule: () => import('./backend'),
  configSchema: RadarGeocodingConfigSchema,
});

export default radarGeocodingManifest;
