import { defineFrontendPlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';
import { pluginManifest } from './manifest';

export const netbirdZoneAccessFrontendManifest = defineFrontendPlugin({
  ...pluginManifest,
  frontend: () => import('./frontend'),
  contract: contractFragment,
});

export default netbirdZoneAccessFrontendManifest;
