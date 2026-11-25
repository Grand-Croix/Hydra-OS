import { defineFrontendPlugin } from '@hydrahost/plugin-sdk';

import { pluginManifest } from './manifest';

// Never references backend NestJS/Prisma code — keeps apps/web's bundle free of those deps.
export const helloWorldFrontendManifest = defineFrontendPlugin({
  ...pluginManifest,
  frontend: () => import('./frontend'),
});

export default helloWorldFrontendManifest;
