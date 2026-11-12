import { definePlugin } from '@hydrahost/plugin-sdk';
import { z } from 'zod';

import { pluginManifest } from './manifest';
import { WEBVM_TERMINAL_HTML, WEBVM_TERMINAL_ISOLATION_HEADERS, WEBVM_TERMINAL_PATHS } from './server-config';

// Frontend-only plugin; this manifest joins the enabled-plugins registry (which
// gates the sidebar entry) and must never reference frontend code (./frontend-manifest).
export const webvmTerminalManifest = definePlugin({
  ...pluginManifest,
  // No runtime settings; the empty schema keeps the registry entry uniform
  // (`settings: {}`) with every other plugin.
  configSchema: z.object({}).describe('webvm-terminal plugin settings (none — frontend-only).'),
  documents: [
    {
      paths: WEBVM_TERMINAL_PATHS,
      file: WEBVM_TERMINAL_HTML,
      headers: WEBVM_TERMINAL_ISOLATION_HEADERS,
      csp: {
        scriptSrc: ['https://cxrtnc.leaningtech.com', "'wasm-unsafe-eval'"],
        workerSrc: ['blob:'],
        connectSrc: ['data:', 'wss://disks.webvm.io', 'https://cxrtnc.leaningtech.com'],
      },
    },
  ],
});

export default webvmTerminalManifest;
