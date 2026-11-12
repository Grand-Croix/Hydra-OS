import { DiscoveryError, type DiscoveryErrorCode } from '@better-auth/sso';

// Excludes `offline_access`: nothing here reads an IdP's refresh token back, and Google/Cognito
// both reject it at the authorization redirect (`invalid_scope`) before any login screen.
export const DEFAULT_OIDC_SCOPES = ['openid', 'email', 'profile'] as const;

const MULTI_TENANT_ISSUER_SEGMENTS = new Set(['common', 'organizations']);

export const ENTRA_EMAIL_VERIFIED_CLAIM = 'xms_edov';

export function isEntraIssuer(issuer: string): boolean {
  try {
    return new URL(issuer).hostname.toLowerCase().includes('microsoftonline');
  } catch {
    return false;
  }
}

// Microsoft's common/organizations discovery documents return an unsubstituted `{tenantid}`
// issuer placeholder, which always fails better-auth's strict issuer-equality check.
export function isUnsubstitutedEntraMultiTenantIssuer(issuer: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(issuer);
  } catch {
    return false;
  }
  if (!parsed.hostname.toLowerCase().includes('microsoftonline')) return false;
  const segments = parsed.pathname.split('/').map((segment) => segment.toLowerCase());
  return segments.some((segment) => MULTI_TENANT_ISSUER_SEGMENTS.has(segment));
}

export const ENTRA_MULTI_TENANT_ISSUER_MESSAGE =
  'This issuer is a multi-tenant Microsoft Entra endpoint ("common" or "organizations"); its discovery document ' +
  'does not substitute your tenant ID, which fails issuer validation. Use your tenant-specific issuer instead, ' +
  'e.g. https://login.microsoftonline.com/<tenant-id>/v2.0.';

// Omits the library's own `error.message`: some codes (e.g. discovery_private_host) carry
// internal details in it. Codes not listed here fall back to the generic discovery message.
const SAFE_DISCOVERY_ERROR_MESSAGES: Partial<Record<DiscoveryErrorCode, string>> = {
  issuer_mismatch:
    'The issuer in the OIDC discovery document does not match the issuer URL you entered. This is usually a ' +
    'reverse-proxy hostname mismatch (for Keycloak, check that KC_HOSTNAME matches the issuer exactly).',
  discovery_incomplete:
    'The OIDC discovery document is missing required fields (authorization, token, or JWKS endpoint). Verify the ' +
    'issuer points at a complete, spec-compliant OIDC provider.',
  discovery_invalid_url:
    'One of the OIDC provider’s endpoint URLs in its discovery document is invalid or uses an unsupported ' +
    'protocol.',
  discovery_private_host:
    'The OIDC provider’s discovery document points at a host that is not publicly routable from here. If this ' +
    'is an internal identity provider, it is not reachable from this environment.',
};

// Returns null for anything not a curated DiscoveryError code, so the caller falls back to its
// own generic message.
export function describeSsoDiscoveryError(error: unknown): string | null {
  if (!(error instanceof DiscoveryError)) return null;
  return SAFE_DISCOVERY_ERROR_MESSAGES[error.code] ?? null;
}
