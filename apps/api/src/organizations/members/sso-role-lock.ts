import { BadRequestException } from '@nestjs/common';
import { domainMatches } from '@repo/sso';
import type { SsoLockGateInfo } from 'src/organizations/sso/organization-sso.repository';

/** Shared across every endpoint that can change a member's role, so a locked member sees the
 *  same explanation no matter which one rejected the edit. */
export const ROLE_LOCKED_BY_IDP_MESSAGE =
  "This member's role is managed by the organization's identity provider role mapping and must be changed there";

/** True only when domain matches, the provider is enabled, AND role-mapping is configured —
 *  SSO being enabled alone is not enough; unconfigured role-mapping leaves roles editable. */
export function isRoleLockedByIdp(email: string, provider: SsoLockGateInfo | null): boolean {
  if (!provider) return false;
  if (!provider.enabled) return false;
  if (!provider.rolesClaimName) return false;
  if (provider.roleMappingCount === 0) return false;

  const emailDomain = email.trim().toLowerCase().split('@')[1];
  if (!emailDomain) return false;

  return domainMatches(emailDomain, provider.domain);
}

/** Shared fetch→check→throw gate for every endpoint that can change a member's role: throws the
 *  shared rejection when the role is locked by IdP mapping, no-ops otherwise. */
export function assertRoleNotLocked(email: string, gate: SsoLockGateInfo | null): void {
  if (isRoleLockedByIdp(email, gate)) {
    throw new BadRequestException(ROLE_LOCKED_BY_IDP_MESSAGE);
  }
}
