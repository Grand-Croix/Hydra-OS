// Proves: the request context takes onStaffHost from the Host header only, also when Express trusts each proxy.
// Setup: an Express app with trust proxy on, the context middleware and one probe route, served on loopback only.
import express from 'express';
import { once } from 'node:events';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { DesignationOperatorPolicy } from '../authz/operator-policy';
import { ContextMiddleware } from '../context/context.middleware';
import { ContextService } from '../context/context.service';
import type { StaffHost } from '../staff-host';

const staff: StaffHost = {
  origin: 'https://staff.example.com',
  host: 'staff.example.com',
  protocol: 'https',
  customerBaseUrl: 'https://app.example.com',
};

function buildApp(staffHost: StaffHost | null) {
  const contextService = new ContextService(new DesignationOperatorPolicy());
  const middleware = new ContextMiddleware(contextService, staffHost);
  const app = express();
  app.set('trust proxy', true);
  app.use((req, res, next) => middleware.use(req, res, next));
  app.get('/probe', (_req, res) => {
    res.json({ onStaffHost: contextService.onStaffHost });
  });
  return app;
}

async function probe(staffHost: StaffHost | null, headers: Record<string, string>) {
  const server = buildApp(staffHost).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await request(server).get('/probe').set(headers);
  } finally {
    server.close();
  }
}

describe('ContextMiddleware staff hostname', () => {
  it('is true for the staff Host header', async () => {
    const response = await probe(staff, { Host: 'staff.example.com' });

    expect(response.body).toEqual({ onStaffHost: true });
  });

  it('is false for the customer Host header with a forged X-Forwarded-Host', async () => {
    const response = await probe(staff, { Host: 'app.example.com', 'X-Forwarded-Host': 'staff.example.com' });

    expect(response.body).toEqual({ onStaffHost: false });
  });

  it('is false for a forged Forwarded header', async () => {
    const response = await probe(staff, { Host: 'app.example.com', Forwarded: 'host=staff.example.com' });

    expect(response.body).toEqual({ onStaffHost: false });
  });

  it('stays true when X-Forwarded-Host names the customer hostname', async () => {
    const response = await probe(staff, { Host: 'staff.example.com', 'X-Forwarded-Host': 'app.example.com' });

    expect(response.body).toEqual({ onStaffHost: true });
  });

  it('is false for each request when no staff hostname is set', async () => {
    const response = await probe(null, { Host: 'staff.example.com' });

    expect(response.body).toEqual({ onStaffHost: false });
  });
});
