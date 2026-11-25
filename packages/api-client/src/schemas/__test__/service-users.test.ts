import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { contract } from '../../contract/index';
import { serviceUsersRoutes } from '../../contract/service-users';
import { API_KEY_MAX_EXPIRES_IN_MILLISECONDS, API_KEY_MIN_EXPIRES_IN_MILLISECONDS } from '../api-keys';
import {
  CreateServiceUserRequestSchema,
  MintedServiceUserApiKeySchema,
  MintServiceUserApiKeyRequestSchema,
  SERVICE_USER_EMPTY_PERMISSIONS_MESSAGE,
  ServiceUserApiKeySchema,
  ServiceUserSchema,
} from '../service-users';

const mintBase = { name: 'ci', expiresIn: API_KEY_MIN_EXPIRES_IN_MILLISECONDS, permissions: ['device:read'] };

describe('CreateServiceUserRequestSchema', () => {
  it('trims the name and keeps the role id', () => {
    expect(CreateServiceUserRequestSchema.parse({ name: '  ci-runner  ', roleId: 'role-1' })).toEqual({
      name: 'ci-runner',
      roleId: 'role-1',
    });
  });

  it.each([
    ['a blank name', { name: '   ', roleId: 'role-1' }],
    ['a name over 100 characters', { name: 'x'.repeat(101), roleId: 'role-1' }],
    ['a missing role', { name: 'ci-runner' }],
    ['an empty role', { name: 'ci-runner', roleId: '' }],
  ])('rejects %s', (_label, body) => {
    expect(CreateServiceUserRequestSchema.safeParse(body).success).toBe(false);
  });

  it('carries no organization field, so the organization can only come from the request context', () => {
    expect(Object.keys(CreateServiceUserRequestSchema.shape).sort()).toEqual(['name', 'roleId']);
  });
});

describe('MintServiceUserApiKeyRequestSchema', () => {
  it('accepts a scoped key within the expiry bounds', () => {
    expect(MintServiceUserApiKeyRequestSchema.safeParse(mintBase).success).toBe(true);
    expect(
      MintServiceUserApiKeyRequestSchema.safeParse({ ...mintBase, expiresIn: API_KEY_MAX_EXPIRES_IN_MILLISECONDS })
        .success,
    ).toBe(true);
  });

  it('rejects an empty scope with the empty-scope message', () => {
    const result = MintServiceUserApiKeyRequestSchema.safeParse({ ...mintBase, permissions: [] });
    expect(result.error?.issues.map((issue) => issue.message)).toEqual([SERVICE_USER_EMPTY_PERMISSIONS_MESSAGE]);
  });

  it.each([
    ['a missing scope', { name: 'ci', expiresIn: API_KEY_MIN_EXPIRES_IN_MILLISECONDS }],
    ['a missing expiry', { name: 'ci', permissions: ['device:read'] }],
    ['an expiry below one day', { ...mintBase, expiresIn: API_KEY_MIN_EXPIRES_IN_MILLISECONDS - 1 }],
    ['an expiry above 365 days', { ...mintBase, expiresIn: API_KEY_MAX_EXPIRES_IN_MILLISECONDS + 1 }],
    ['a blank name', { ...mintBase, name: '  ' }],
  ])('rejects %s', (_label, body) => {
    expect(MintServiceUserApiKeyRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe('service user response schemas', () => {
  it('parses a listed service user with its keys', () => {
    const parsed = ServiceUserSchema.parse({
      id: 'su-1',
      name: 'ci-runner',
      role: 'Member',
      roleId: 'role-1',
      disabled: false,
      canEnable: false,
      createdAt: '2026-11-13T00:00:00.000Z',
      apiKeys: [
        {
          id: 'key-1',
          name: 'ci',
          start: 'brk_ab',
          expiresAt: null,
          createdAt: '2026-11-13T00:00:00.000Z',
          lastRequest: null,
          permissions: ['device:read'],
        },
      ],
    });
    expect(parsed.apiKeys[0]?.createdAt).toBeInstanceOf(Date);
    expect(parsed.apiKeys[0]?.permissions).toEqual(['device:read']);
    expect(parsed.canEnable).toBe(false);
  });

  it('reports a key that inherits its role as null permissions and requires the field', () => {
    const key = {
      id: 'key-1',
      name: 'ci',
      start: 'brk_ab',
      expiresAt: null,
      createdAt: '2026-11-13T00:00:00.000Z',
      lastRequest: null,
    };
    expect(ServiceUserApiKeySchema.parse({ ...key, permissions: null }).permissions).toBeNull();
    expect(ServiceUserApiKeySchema.parse({ ...key, permissions: [] }).permissions).toEqual([]);
    expect(ServiceUserApiKeySchema.safeParse(key).success).toBe(false);
  });

  it('requires canEnable, so a client cannot guess whether enabling is allowed', () => {
    const { canEnable: _omitted, ...withoutCanEnable } = {
      id: 'su-1',
      name: 'ci-runner',
      role: 'Member',
      roleId: 'role-1',
      disabled: true,
      canEnable: true,
      createdAt: '2026-11-13T00:00:00.000Z',
      apiKeys: [],
    };
    expect(ServiceUserSchema.safeParse(withoutCanEnable).success).toBe(false);
  });

  it('requires an expiration on a minted key', () => {
    const minted = {
      id: 'key-1',
      name: 'ci',
      start: 'brk_ab',
      createdAt: '2026-11-13T00:00:00.000Z',
      lastRequest: null,
      key: 'brk_plaintext',
      permissions: ['device:read'],
    };

    expect(MintedServiceUserApiKeySchema.parse({ ...minted, expiresAt: '2026-12-13T00:00:00.000Z' }).expiresAt).toEqual(
      new Date('2026-12-13T00:00:00.000Z'),
    );
    expect(MintedServiceUserApiKeySchema.shape.expiresAt).toBeInstanceOf(z.ZodDate);
    expect(MintedServiceUserApiKeySchema.shape.expiresAt.description).toBeTruthy();
  });

  it('exposes the plaintext key only on the mint response', () => {
    expect(Object.keys(ServiceUserSchema.shape)).not.toContain('key');
    expect(Object.keys(MintedServiceUserApiKeySchema.shape)).toContain('key');
  });
});

describe('service user routes', () => {
  it.each([
    ['enableServiceUser', contract.enableServiceUser],
    ['removeServiceUser', contract.removeServiceUser],
  ])('answers 409 on %s for a service user the organization cannot change that way', (_name, route) => {
    expect(Object.keys(route.responses)).toContain('409');
  });

  const routes = Object.values(serviceUsersRoutes);

  it('gives every route a summary and a description', () => {
    for (const route of routes) {
      expect(route.summary).toBeTruthy();
      expect(route.description).toBeTruthy();
    }
  });

  it('answers 403 on every route', () => {
    for (const route of routes) {
      expect(Object.keys(route.responses)).toContain('403');
    }
  });

  it.each([
    ['createServiceUser', contract.createServiceUser],
    ['disableServiceUser', contract.disableServiceUser],
    ['enableServiceUser', contract.enableServiceUser],
    ['removeServiceUser', contract.removeServiceUser],
    ['mintServiceUserApiKey', contract.mintServiceUserApiKey],
    ['revokeServiceUserApiKey', contract.revokeServiceUserApiKey],
  ])('answers 404 on %s, which addresses a role, service user or key by id', (_name, route) => {
    expect(Object.keys(route.responses)).toContain('404');
  });

  it('publishes every route in the public API surface', () => {
    for (const route of routes) {
      expect(route.metadata).toEqual({ visibility: 'public' });
    }
  });
});
