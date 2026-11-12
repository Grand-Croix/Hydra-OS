import { describe, expect, it } from 'vitest';

import { webvmTerminalManifest } from '../plugin';
import * as serverConfig from '../server-config';

describe('webvmTerminalManifest', () => {
  it('declares the terminal page as a cross-origin-isolated document with its own csp', () => {
    expect(webvmTerminalManifest.csp).toBeUndefined();
    expect(webvmTerminalManifest.documents).toEqual([
      {
        paths: ['/webvm-terminal', '/webvm-terminal/', '/webvm-terminal.html'],
        file: '/webvm-terminal.html',
        headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' },
        csp: {
          scriptSrc: ['https://cxrtnc.leaningtech.com', "'wasm-unsafe-eval'"],
          workerSrc: ['blob:'],
          connectSrc: ['data:', 'wss://disks.webvm.io', 'https://cxrtnc.leaningtech.com'],
        },
      },
    ]);
  });

  it('exports one isolation header set for the dev server and the document', () => {
    expect(Object.keys(serverConfig)).not.toContain('WEBVM_TERMINAL_COEP_HEADERS');
    expect(webvmTerminalManifest.documents?.[0]?.headers).toEqual(serverConfig.WEBVM_TERMINAL_ISOLATION_HEADERS);
  });
});
