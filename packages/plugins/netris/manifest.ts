import { defineManifest } from '@hydrahost/plugin-sdk';

export const pluginManifest = defineManifest({
  id: 'netris',
  version: '0.1.0',
  provides: ['hydraos/sdn-provider/v1'],
});
