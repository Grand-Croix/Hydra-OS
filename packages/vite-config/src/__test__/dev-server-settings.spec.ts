import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { once } from 'node:events';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createServer as createViteServer } from 'vite';

import {
  DEV_PROXY_FORWARDING,
  devBindHost,
  devStaffHostForwarding,
  devStrictPort,
  keepStaffHost,
} from '../dev-server.js';

describe('devBindHost', () => {
  beforeEach(() => {
    vi.stubEnv('HOST', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns undefined when HOST is unset and no fallback is given', () => {
    expect(devBindHost()).toBeUndefined();
  });

  it('returns the fallback when HOST is unset', () => {
    expect(devBindHost('127.0.0.1')).toBe('127.0.0.1');
  });

  it('prefers HOST over the fallback', () => {
    vi.stubEnv('HOST', '0.0.0.0');
    expect(devBindHost('127.0.0.1')).toBe('0.0.0.0');
  });
});

describe('devStrictPort', () => {
  beforeEach(() => {
    vi.stubEnv('PORT', '');
    vi.stubEnv('VITE_STRICT_PORT', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is strict when no port was named', () => {
    expect(devStrictPort()).toBe(true);
  });

  it('allows a fallback port when PORT was named', () => {
    vi.stubEnv('PORT', '5173');
    expect(devStrictPort()).toBe(false);
  });

  it('stays strict when VITE_STRICT_PORT overrides a named PORT', () => {
    vi.stubEnv('PORT', '5173');
    vi.stubEnv('VITE_STRICT_PORT', 'true');
    expect(devStrictPort()).toBe(true);
  });

  it('ignores a VITE_STRICT_PORT value other than the exact string true', () => {
    vi.stubEnv('PORT', '5173');
    vi.stubEnv('VITE_STRICT_PORT', '1');
    expect(devStrictPort()).toBe(false);
  });
});

describe('DEV_PROXY_FORWARDING', () => {
  it('rewrites the host and appends the forwarded headers', () => {
    expect(DEV_PROXY_FORWARDING).toEqual({ changeOrigin: true, xfwd: true });
  });
});

function portOf(address: AddressInfo | string | null | undefined): number {
  if (address === null || address === undefined || typeof address === 'string') {
    throw new Error('the server has no port');
  }
  return address.port;
}

describe('devStaffHostForwarding', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('adds nothing when the hub has no staff hostname', () => {
    vi.stubEnv('STAFF_BASE_URL', '');

    expect(devStaffHostForwarding(undefined)).toEqual({});
    expect(devStaffHostForwarding('not a url')).toEqual({});
  });

  it('adds a configure hook for a staff hostname', () => {
    expect(typeof devStaffHostForwarding('http://staff.localhost:5173').configure).toBe('function');
  });

  it('reads STAFF_BASE_URL when it gets no argument', () => {
    vi.stubEnv('STAFF_BASE_URL', 'http://staff.localhost:5173');

    expect(typeof devStaffHostForwarding().configure).toBe('function');
  });

  it('keeps the Host header of a request on the staff hostname', () => {
    const setHeader = vi.fn();

    keepStaffHost('staff.localhost:5173')({ setHeader }, { headers: { host: 'Staff.localhost:5173' } });

    expect(setHeader).toHaveBeenCalledTimes(1);
    expect(setHeader).toHaveBeenCalledWith('host', 'Staff.localhost:5173');
  });

  it('leaves each other hostname to the proxy', () => {
    const setHeader = vi.fn();
    const keep = keepStaffHost('staff.localhost:5173');

    keep({ setHeader }, { headers: { host: 'localhost:5173' } });
    keep({ setHeader }, { headers: { host: 'evilstaff.localhost:5173' } });
    keep({ setHeader }, { headers: {} });

    expect(setHeader).not.toHaveBeenCalled();
  });

  it('sends the staff Host header through the dev proxy and the target Host for each other hostname', async () => {
    const upstream = createHttpServer((req, res) => {
      res.end(JSON.stringify({ host: req.headers.host }));
    });
    upstream.listen(0, '127.0.0.1');
    await once(upstream, 'listening');
    const target = `127.0.0.1:${portOf(upstream.address())}`;
    const staffHost = 'staff.localhost:5173';
    const vite = await createViteServer({
      configFile: false,
      logLevel: 'silent',
      server: {
        host: '127.0.0.1',
        port: 0,
        proxy: {
          '/api': { target: `http://${target}`, ...DEV_PROXY_FORWARDING, ...devStaffHostForwarding(`http://${staffHost}`) },
        },
      },
    });
    await vite.listen();
    const port = portOf(vite.httpServer?.address());
    const hostSeenFor = (host: string) =>
      new Promise<string>((resolve, reject) => {
        const request = httpRequest({ host: '127.0.0.1', port, path: '/api/probe', headers: { host } }, (response) => {
          let body = '';
          response.on('data', (chunk: Buffer) => (body += chunk.toString()));
          response.on('end', () => resolve(body));
        });
        request.on('error', reject);
        request.end();
      });

    try {
      expect(await hostSeenFor(staffHost)).toBe(JSON.stringify({ host: staffHost }));
      expect(await hostSeenFor('localhost:5173')).toBe(JSON.stringify({ host: target }));
    } finally {
      await vite.close();
      upstream.close();
    }
  });
});
