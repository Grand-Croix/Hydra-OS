import type { z } from 'zod';

import type { webvmTerminalManifest } from './plugin';

declare module '@hydrahost/plugin-sdk' {
  interface PluginSettings {
    '@hydrahost/plugin-webvm-terminal': z.input<NonNullable<(typeof webvmTerminalManifest)['configSchema']>>;
  }
}
