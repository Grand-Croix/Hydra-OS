// Proves: GET .../sso-provider answers a typed 404 JSON body when nothing is configured, never an empty 200.
// Setup: the real OrganizationSsoController over HTTP with a stubbed service; verify-domain is a pass-through.
import { INestApplication, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'http';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { OrganizationSsoController } from '../organization-sso.controller';
import { OrganizationSsoService } from '../organization-sso.service';
import { SsoDomainCheckThrottleGuard } from '../sso-domain-check.guard';
import { SsoVerifyDomainThrottleGuard } from '../sso-verify-domain.guard';

const PATH = '/api/v1/organizations/sso-provider';

describe('OrganizationSsoController GET provider (HTTP)', () => {
  let app: INestApplication;
  let server: Server;
  const getProvider = vi.fn();
  const verifyDomain = vi.fn();
  const testConnection = vi.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [OrganizationSsoController],
      providers: [{ provide: OrganizationSsoService, useValue: { getProvider, verifyDomain, testConnection } }],
    })
      .overrideGuard(SsoDomainCheckThrottleGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(SsoVerifyDomainThrottleGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    server = app.getHttpServer() as Server;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    getProvider.mockReset();
    verifyDomain.mockReset();
    testConnection.mockReset();
  });

  it('answers 404 with a JSON message when no provider is configured', async () => {
    getProvider.mockRejectedValue(new NotFoundException('No SSO provider is configured for this organization'));

    const response = await request(server).get(PATH);

    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.body).toMatchObject({ message: 'No SSO provider is configured for this organization' });
  });

  it('answers 200 with the provider as JSON when one exists', async () => {
    const provider = {
      providerId: 'org-1',
      issuer: 'https://idp.example.com',
      domain: 'example.com',
      clientId: 'client-1',
      enabled: true,
      required: false,
      domainVerification: { status: 'verified', recordName: 'n', recordValue: 'v', verifiedAt: new Date('2026-01-01') },
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-02'),
    };
    getProvider.mockResolvedValue(provider);

    const response = await request(server).get(PATH);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ providerId: 'org-1', clientId: 'client-1' });
  });

  it('answers the verify-domain result as JSON', async () => {
    verifyDomain.mockResolvedValue({
      status: 'pending',
      recordName: '_hydraos-sso.example.com',
      recordValue: 'hydraos-sso-verification=abc',
      reason: 'No TXT record was found',
      verifiedAt: null,
    });

    const response = await request(server).post(`${PATH}/verify-domain`).send({});

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'pending', recordName: '_hydraos-sso.example.com' });
  });
});

describe('OrganizationSsoController POST test-connection (HTTP)', () => {
  let app: INestApplication;
  let server: Server;
  const getProvider = vi.fn();
  const testConnection = vi.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [OrganizationSsoController],
      providers: [{ provide: OrganizationSsoService, useValue: { getProvider, testConnection } }],
    })
      .overrideGuard(SsoDomainCheckThrottleGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(SsoVerifyDomainThrottleGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    server = app.getHttpServer() as Server;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    testConnection.mockReset();
  });

  it('answers 404 with a JSON body when no provider is configured', async () => {
    testConnection.mockRejectedValue(new NotFoundException('No SSO provider is configured for this organization'));

    const response = await request(server).post(`${PATH}/test-connection`).send({});

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ message: 'No SSO provider is configured for this organization' });
  });

  it('answers 200 with the discriminated status shape as JSON', async () => {
    testConnection.mockResolvedValue({
      discovery: { ok: true, error: null },
      roleMapping: {
        claimNameConfigured: true,
        mappingCount: 1,
        hasOwnerCapableMapping: false,
        status: 'configured-and-verified',
        lastVerifiedAt: new Date('2026-03-01'),
        lastResolvedRoleName: 'Admin',
      },
      overallStatus: 'ok',
    });

    const response = await request(server).post(`${PATH}/test-connection`).send({});

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      discovery: { ok: true, error: null },
      roleMapping: { status: 'configured-and-verified', lastResolvedRoleName: 'Admin' },
      overallStatus: 'ok',
    });
  });
});
