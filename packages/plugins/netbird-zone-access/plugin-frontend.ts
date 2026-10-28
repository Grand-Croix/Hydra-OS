import { defineFrontendPlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';

export const netbirdZoneAccessFrontendManifest = defineFrontendPlugin({
  id: 'netbird-zone-access',
  version: '0.1.0',
  frontend: () => import('./frontend'),
  contract: contractFragment,
});

export default netbirdZoneAccessFrontendManifest;
