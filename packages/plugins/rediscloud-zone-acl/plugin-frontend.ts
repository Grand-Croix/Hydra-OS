import { defineFrontendPlugin } from '@hydrahost/plugin-sdk';

import { pluginManifest } from './manifest';

// operatorOnly is defense-in-depth only — the backend gates every handler via PluginOperatorGuard (instance operator
// or the admin organization) plus the per-plugin permission keys. Must never reference backend NestJS/Prisma.
export const rediscloudZoneAclFrontendManifest = defineFrontendPlugin({
  ...pluginManifest,
  frontend: () => import('./frontend'),
});

export default rediscloudZoneAclFrontendManifest;
