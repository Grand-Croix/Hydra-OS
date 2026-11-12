import { defineManifest } from '@hydrahost/plugin-sdk';

export const pluginManifest = defineManifest({
  id: 'radar-geocoding',
  version: '0.1.0',
  provides: ['hydraos/geocoder/v1'],
});
