import { defineFrontendPlugin } from '@hydrahost/plugin-sdk';

import { pluginManifest } from './manifest';

export const webvmTerminalFrontendManifest = defineFrontendPlugin({
  ...pluginManifest,
  frontend: () => import('./frontend'),
});

export default webvmTerminalFrontendManifest;
