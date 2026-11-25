import { defineFrontendPlugin } from '@hydrahost/plugin-sdk';

import { pluginManifest } from './manifest';

export const netbirdZoneAccessFrontendManifest = defineFrontendPlugin({
  ...pluginManifest,
  frontend: () => import('./frontend'),
});

export default netbirdZoneAccessFrontendManifest;
