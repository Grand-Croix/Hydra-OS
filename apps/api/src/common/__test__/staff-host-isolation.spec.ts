// Proves: the staff hostname refuses each request of another origin, and the CORS answer names the origin of the hostname of the request.
// Setup: an Express app with the guard and one route that counts its calls, served on loopback only.
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import express, { type Express, type Request } from 'express';
import { once } from 'node:events';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import type { StaffHost } from '../staff-host';
import { hubCorsDelegate, staffHostOriginGuard } from '../staff-host-isolation';

const STAFF_ORIGIN = 'https://staff.example.com';
const CUSTOMER_ORIGIN = 'https://app.example.com';
const STAFF = 'staff.example.com';
const CUSTOMER = 'app.example.com';

const staff: StaffHost = {
  origin: STAFF_ORIGIN,
  host: STAFF,
  protocol: 'https',
  customerBaseUrl: CUSTOMER_ORIGIN,
};

function buildApp(staffHost: StaffHost | null = staff) {
  const route = vi.fn();
  const app = express();
  app.use(staffHostOriginGuard(staffHost));
  app.all('/probe', (_req, res) => {
    route();
    res.json({ ok: true });
  });
  return { app, route };
}

type Method = 'get' | 'head' | 'post' | 'options';
const READ_METHODS: Method[] = ['get', 'head'];

async function send(app: Express, method: Method, headers: Record<string, string>) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await request(server)[method]('/probe').set(headers);
  } finally {
    server.close();
  }
}

function corsOptionsFor(host: string, staffHost: StaffHost | null = staff): CorsOptions {
  let options: CorsOptions | undefined;
  const delegate = hubCorsDelegate({ staffHost, customerOrigin: CUSTOMER_ORIGIN });
  const req: Pick<Request, 'headers'> = { headers: { host } };
  delegate(req, (_error, resolved) => {
    options = resolved;
  });
  if (options === undefined) throw new Error('the delegate gave no options');
  return options;
}

describe('staffHostOriginGuard', () => {
  it('passes each request on the customer hostname', async () => {
    const { app, route } = buildApp();

    const response = await send(app, 'post', { Host: CUSTOMER, Origin: 'https://evil.example' });

    expect(response.status).toBe(200);
    expect(route).toHaveBeenCalledTimes(1);
  });

  it('passes a same-origin request on the staff hostname', async () => {
    const { app, route } = buildApp();

    const post = await send(app, 'post', { Host: STAFF, Origin: STAFF_ORIGIN });
    const get = await send(app, 'get', { Host: STAFF, 'Sec-Fetch-Site': 'same-origin' });

    expect(post.status).toBe(200);
    expect(get.status).toBe(200);
    expect(route).toHaveBeenCalledTimes(2);
  });

  it('refuses the customer origin on the staff hostname', async () => {
    const { app, route } = buildApp();

    const response = await send(app, 'post', { Host: STAFF, Origin: CUSTOMER_ORIGIN });

    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      statusCode: 403,
      message: 'Cross-origin requests are not accepted on this hostname',
    });
    expect(route).not.toHaveBeenCalled();
  });

  it('refuses a preflight of the customer origin', async () => {
    const { app, route } = buildApp();

    const response = await send(app, 'options', { Host: STAFF, Origin: CUSTOMER_ORIGIN, 'Access-Control-Request-Method': 'POST' });

    expect(response.status).toBe(403);
    expect(route).not.toHaveBeenCalled();
  });

  it.each(['same-site', 'cross-site'])(
    'refuses a %s request with no Origin that is not a navigation',
    async (site) => {
      const { app, route } = buildApp();

      const response = await send(app, 'get', { Host: STAFF, 'Sec-Fetch-Site': site, 'Sec-Fetch-Mode': 'no-cors' });

      expect(response.status).toBe(403);
      expect(route).not.toHaveBeenCalled();
    },
  );

  it.each(READ_METHODS)('passes a cross-site %s navigation with no Origin', async (method) => {
    const { app, route } = buildApp();

    const response = await send(app, method, { Host: STAFF, 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate' });

    expect(response.status).toBe(200);
    expect(route).toHaveBeenCalledTimes(1);
  });

  it.each(['same-site', 'cross-site'])('refuses a %s post navigation with no Origin', async (site) => {
    const { app, route } = buildApp();

    const response = await send(app, 'post', { Host: STAFF, 'Sec-Fetch-Site': site, 'Sec-Fetch-Mode': 'navigate' });

    expect(response.status).toBe(403);
    expect(route).not.toHaveBeenCalled();
  });

  it('refuses Origin: null', async () => {
    const { app, route } = buildApp();

    const response = await send(app, 'post', { Host: STAFF, Origin: 'null' });

    expect(response.status).toBe(403);
    expect(route).not.toHaveBeenCalled();
  });

  it('refuses a cross-site navigation that carries a foreign Origin', async () => {
    const { app, route } = buildApp();

    const response = await send(app, 'post', { Host: STAFF, Origin: CUSTOMER_ORIGIN, 'Sec-Fetch-Site': 'same-site', 'Sec-Fetch-Mode': 'navigate' });

    expect(response.status).toBe(403);
    expect(route).not.toHaveBeenCalled();
  });

  it('passes a request with no Origin and no fetch metadata', async () => {
    const { app, route } = buildApp();

    const response = await send(app, 'get', { Host: STAFF, 'x-api-key': 'key' });

    expect(response.status).toBe(200);
    expect(route).toHaveBeenCalledTimes(1);
  });

  it('does not take the hostname from a forged X-Forwarded-Host', async () => {
    const { app, route } = buildApp();
    app.set('trust proxy', true);

    const response = await send(app, 'post', { Host: STAFF, 'X-Forwarded-Host': CUSTOMER, Origin: CUSTOMER_ORIGIN });

    expect(response.status).toBe(403);
    expect(route).not.toHaveBeenCalled();
  });

  it('passes each request when the hub has no staff hostname', async () => {
    const { app, route } = buildApp(null);

    const response = await send(app, 'post', { Host: STAFF, Origin: CUSTOMER_ORIGIN });

    expect(response.status).toBe(200);
    expect(route).toHaveBeenCalledTimes(1);
  });
});

describe('hubCorsDelegate', () => {
  it('names the staff origin on the staff hostname and the customer origin on each other hostname', () => {
    expect(corsOptionsFor(STAFF).origin).toBe(STAFF_ORIGIN);
    expect(corsOptionsFor(CUSTOMER).origin).toBe(CUSTOMER_ORIGIN);
    expect(corsOptionsFor('hydraos.example.net').origin).toBe(CUSTOMER_ORIGIN);
  });

  it('names the customer origin on each hostname when the hub has no staff hostname', () => {
    expect(corsOptionsFor(STAFF, null).origin).toBe(CUSTOMER_ORIGIN);
    expect(corsOptionsFor(CUSTOMER, null).origin).toBe(CUSTOMER_ORIGIN);
  });

  it('keeps the present credentials, methods and headers', () => {
    expect(corsOptionsFor(STAFF)).toMatchObject({
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
      exposedHeaders: ['Content-Disposition', 'X-Event-Log-Truncated'],
    });
    expect(corsOptionsFor(CUSTOMER)).toMatchObject({
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
      exposedHeaders: ['Content-Disposition', 'X-Event-Log-Truncated'],
    });
  });
});

describe('hubCorsDelegate through enableCors', () => {
  it('answers a preflight on each hostname with the origin of that hostname only', async () => {
    const moduleRef = await Test.createTestingModule({}).compile();
    const app = moduleRef.createNestApplication<NestExpressApplication>();
    app.enableCors(hubCorsDelegate({ staffHost: staff, customerOrigin: CUSTOMER_ORIGIN }));
    await app.listen(0, '127.0.0.1');
    const preflight = (host: string, origin: string) =>
      request(app.getHttpServer())
        .options('/probe')
        .set({ Host: host, Origin: origin, 'Access-Control-Request-Method': 'POST' });

    try {
      const onStaff = await preflight(STAFF, STAFF_ORIGIN);
      const staffOriginOnCustomer = await preflight(CUSTOMER, STAFF_ORIGIN);
      const onCustomer = await preflight(CUSTOMER, CUSTOMER_ORIGIN);

      expect(onStaff.headers['access-control-allow-origin']).toBe(STAFF_ORIGIN);
      expect(staffOriginOnCustomer.headers['access-control-allow-origin']).toBe(CUSTOMER_ORIGIN);
      expect(onCustomer.headers['access-control-allow-origin']).toBe(CUSTOMER_ORIGIN);
      expect(onStaff.headers['access-control-allow-credentials']).toBe('true');
    } finally {
      await app.close();
    }
  });
});
