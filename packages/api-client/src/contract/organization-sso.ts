import { initContract } from '@ts-rest/core';
import { z } from 'zod';
import { ErrorResponseSchema } from '../schemas/index';
import {
  CheckSsoDomainResponseSchema,
  OrganizationSsoProviderSchema,
  SsoRoleMappingIdParamSchema,
  SsoRoleMappingSchema,
  TestSsoConnectionResponseSchema,
  UpsertOrganizationSsoProviderRequestSchema,
  UpsertSsoRoleMappingRequestSchema,
  VerifySsoDomainResponseSchema,
} from '../schemas/organization-sso';
import { type RouteMetadata } from './metadata';
import { authedRoleGatedErrorResponses } from './responses';

const c = initContract();

export const organizationSsoRoutes = c.router({
  checkSsoDomain: {
    method: 'GET',
    path: '/sso/domain-check',
    query: z.object({
      email: z.string().email().describe('Email address whose domain is checked for an enabled SSO provider'),
    }),
    responses: {
      200: CheckSsoDomainResponseSchema,
      400: ErrorResponseSchema,
      429: ErrorResponseSchema,
    },
    summary: 'Check whether SSO is available for an email domain',
    description:
      'Public, rate-limited check used by the login page to offer SSO sign-in for a typed email; only verified domains are offered. Returns only an availability boolean and never discloses provider details.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  getOrganizationSsoProvider: {
    method: 'GET',
    path: '/organizations/sso-provider',
    responses: {
      ...authedRoleGatedErrorResponses,
      200: OrganizationSsoProviderSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Get the SSO provider for the active organization',
    description:
      'Returns the OIDC SSO provider configured for the active organization, or 404 when none is configured. The client secret is write-only and never returned. Requires organization:configure-sso.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  upsertOrganizationSsoProvider: {
    method: 'PUT',
    path: '/organizations/sso-provider',
    body: UpsertOrganizationSsoProviderRequestSchema,
    responses: {
      ...authedRoleGatedErrorResponses,
      200: OrganizationSsoProviderSchema,
      400: ErrorResponseSchema,
    },
    summary: 'Create or update the SSO provider for the active organization',
    description:
      'Configures the OIDC SSO provider for the active organization. Returns 400 for consumer email domains, a missing client secret on first configuration, or enabling or requiring SSO before the domain is verified. Changing the domain resets verification and disables SSO. Returns 403 when a non-owner-capable actor changes the issuer, client credentials, domain, or roles claim while a role mapping grants an owner-capable role. Requires organization:configure-sso.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  verifyOrganizationSsoDomain: {
    method: 'POST',
    path: '/organizations/sso-provider/verify-domain',
    body: z.object({}),
    responses: {
      ...authedRoleGatedErrorResponses,
      200: VerifySsoDomainResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
      429: ErrorResponseSchema,
    },
    summary: 'Verify the SSO domain by its DNS TXT record',
    description:
      'Looks up the _hydraos-sso TXT record for the provider domain and marks the domain verified when it carries the expected value; answers pending with the record to publish when it is absent and failed when DNS cannot be queried. Rate limited per organization; requires organization:configure-sso.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  deleteOrganizationSsoProvider: {
    method: 'DELETE',
    path: '/organizations/sso-provider',
    body: z.object({}),
    responses: {
      ...authedRoleGatedErrorResponses,
      200: z.object({
        success: z.literal(true).describe('Always true when the SSO provider was deleted'),
      }),
      404: ErrorResponseSchema,
    },
    summary: 'Delete the SSO provider for the active organization',
    description:
      'Removes the OIDC SSO provider configured for the active organization; members revert to password sign-in. Returns 404 when no provider is configured. Requires organization:configure-sso.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  listSsoRoleMappings: {
    method: 'GET',
    path: '/organizations/sso-provider/role-mappings',
    responses: {
      ...authedRoleGatedErrorResponses,
      200: z.array(SsoRoleMappingSchema),
      404: ErrorResponseSchema,
    },
    summary: 'List the SSO role-claim mappings for the active organization',
    description:
      "Returns every external IdP role-claim value mapped to an internal organization role for the active organization's SSO provider, ordered by external value. Returns 404 when no provider is configured. Requires organization:configure-sso.",
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  upsertSsoRoleMapping: {
    method: 'PUT',
    path: '/organizations/sso-provider/role-mappings',
    body: UpsertSsoRoleMappingRequestSchema,
    responses: {
      ...authedRoleGatedErrorResponses,
      200: SsoRoleMappingSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Create or update an SSO role-claim mapping entry',
    description:
      'Creates or replaces the mapping from one external IdP role-claim value to one internal organization role, keyed by the external value. Mapping to an owner-capable role requires an owner-capable actor (403 otherwise), and 404s when no SSO provider is configured for the organization. Requires organization:configure-sso.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  testOrganizationSsoConnection: {
    method: 'POST',
    path: '/organizations/sso-provider/test-connection',
    body: z.object({}),
    responses: {
      ...authedRoleGatedErrorResponses,
      200: TestSsoConnectionResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Live-test the SSO provider configuration for the active organization',
    description:
      "Re-runs OIDC discovery against the provider's issuer right now (never a cached result) and reports the structural validity of its role-claim mapping, together with whether a claim value has ever actually resolved to a mapped role at a member login. Returns 404 when no provider is configured. Requires organization:configure-sso.",
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  deleteSsoRoleMapping: {
    method: 'DELETE',
    path: '/organizations/sso-provider/role-mappings/:mappingId',
    pathParams: SsoRoleMappingIdParamSchema,
    body: z.object({}),
    responses: {
      ...authedRoleGatedErrorResponses,
      200: z.object({
        success: z.literal(true).describe('Always true when the mapping was deleted'),
      }),
      404: ErrorResponseSchema,
    },
    summary: 'Delete an SSO role-claim mapping entry',
    description:
      "Removes one external-role-to-internal-role mapping entry; a member whose claim value matched it keeps their current role and is no longer re-synced from it on later logins. Returns 404 when the mapping does not exist for the organization's provider. Requires organization:configure-sso.",
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
});
