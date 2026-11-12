// Drives the plugin on a real Vite dev server on an ephemeral port; a probe plugin registered after it
// answers /probe, so reaching it proves the stub handed the request on.
import { createServer, type Plugin, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { devEnvConfigStub } from '../dev-server.js';

const probe: Plugin = {
  name: 'probe',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url !== '/probe') return next();
      res.end('next-reached');
    });
  },
};

let server: ViteDevServer;
let baseUrl: string;

beforeAll(async () => {
  server = await createServer({
    configFile: false,
    logLevel: 'silent',
    plugins: [devEnvConfigStub(), probe],
    server: { host: '127.0.0.1', port: 0, watch: null },
  });
  await server.listen();
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error('dev server did not report a local url');
  baseUrl = local;
});

afterAll(async () => {
  await server.close();
});

describe('devEnvConfigStub', () => {
  it('answers /env-config.js with an empty runtime env in dev', async () => {
    const response = await fetch(new URL('/env-config.js?v=1', baseUrl));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/javascript');
    expect(await response.text()).toBe('window.__ENV__ = {};');
  });

  it('passes every other path to the next handler', async () => {
    const response = await fetch(new URL('/probe', baseUrl));

    expect(await response.text()).toBe('next-reached');
  });

  it('runs only under the dev server', () => {
    expect(devEnvConfigStub().apply).toBe('serve');
  });
});
