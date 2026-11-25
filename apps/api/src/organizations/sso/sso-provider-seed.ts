import { ConflictException } from '@nestjs/common';
import { isUniqueViolation, type SsoProvider } from '@repo/database';
import {
  requireUnchanged,
  ssoProviderIdForOrganization,
  type OrganizationSsoProviderWriter,
} from './organization-sso-provider.writer';
import { type OrganizationSsoRepository, type SsoProviderWrite } from './organization-sso.repository';

export interface SsoProviderSeedDeps {
  writer: Pick<
    OrganizationSsoProviderWriter,
    | 'buildNewConfig'
    | 'createProvider'
    | 'hasReadableSecret'
    | 'planUpdate'
    | 'applyConfigChange'
    | 'withVerificationToken'
    | 'hasEncryptedSecret'
  >;
  repository: Pick<OrganizationSsoRepository, 'findByProviderId' | 'markDomainVerified' | 'updateIfUnchanged'>;
}

type ProviderKeyOutsideSeedOptions =
  | 'organizationId'
  | 'enabled'
  | 'required'
  | 'issuer'
  | 'sessionsValidFrom'
  | 'domain'
  | 'oidcConfig'
  | 'domainVerificationToken'
  | 'domainVerifiedAt'
  | 'domainSupersededAt'
  | 'rolesClaimName'
  // a seeded provider names no break-glass account, so the seed leaves the strict options as they are
  | 'strict'
  | 'breakGlassUserId'
  | 'demoteOnMissingClaim';

// a new key of SsoProviderWrite fails the build here until it is an option or is listed above
export type SsoProviderSeedOptionKey = Exclude<keyof SsoProviderWrite, ProviderKeyOutsideSeedOptions>;
export type SsoProviderSeedOptions = Pick<SsoProviderWrite, SsoProviderSeedOptionKey>;

type ProviderCreateRow = Parameters<OrganizationSsoProviderWriter['createProvider']>[0];
// createProvider copies its row by name, so an option key that its row type does not name fails the build here
type SeedOptionsAtCreate = Pick<ProviderCreateRow, SsoProviderSeedOptionKey>;

type OptionDiffers = (row: SsoProvider, options: SsoProviderSeedOptions) => boolean;

const optionDiffers: Record<SsoProviderSeedOptionKey, OptionDiffers> = {
  exactDomain: (row, options) => options.exactDomain !== undefined && options.exactDomain !== row.exactDomain,
  defaultRoleId: (row, options) => options.defaultRoleId !== undefined && options.defaultRoleId !== row.defaultRoleId,
};

export interface SsoProviderSeedSpec {
  organizationId: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  domain: string;
  rolesClaimName?: string;
  /** An absent key keeps the stored value. */
  options?: SsoProviderSeedOptions;
}

export type SsoProviderSeedOutcome =
  | { status: 'created-elsewhere'; providerId: string }
  | { status: 'created' | 'updated' | 'unchanged'; providerId: string; domainVerified: boolean };

/** Makes the provider row of one organization hold the seed values and verifies its domain with no DNS proof. */
export async function reconcileSeededSsoProvider(
  deps: SsoProviderSeedDeps,
  spec: SsoProviderSeedSpec,
): Promise<SsoProviderSeedOutcome> {
  const providerId = ssoProviderIdForOrganization(spec.organizationId);

  const reconciled = await reconcileProviderWithOneRetry(deps, spec, providerId);
  if (!reconciled) return { status: 'created-elsewhere', providerId };
  const { row } = reconciled;

  let domainVerified = false;
  if (!row.domainVerifiedAt) {
    const claim = await deps.writer.withVerificationToken(row);
    const count = await deps.repository.markDomainVerified(
      providerId,
      claim.domain,
      claim.domainVerificationToken,
      new Date(),
      { enabled: true },
    );
    // replicas boot together: a lost compare-and-swap is fine when the winner verified the same domain
    if (count !== 1 && !(await isVerifiedFor(deps, providerId, claim.domain))) {
      throw new Error(`SSO provider ${providerId} changed while its domain was verified`);
    }
    domainVerified = count === 1;
  }

  const status = reconciled.status === 'unchanged' && domainVerified ? 'updated' : reconciled.status;
  return { status, providerId, domainVerified };
}

async function isVerifiedFor(deps: SsoProviderSeedDeps, providerId: string, domain: string): Promise<boolean> {
  const current = await deps.repository.findByProviderId(providerId);
  return current?.domain === domain && current.domainVerifiedAt !== null;
}

async function reconcileProvider(
  deps: SsoProviderSeedDeps,
  spec: SsoProviderSeedSpec,
  providerId: string,
): Promise<{ row: SsoProvider; status: 'created' | 'updated' | 'unchanged' } | null> {
  const { organizationId, issuer, clientId, clientSecret, domain, rolesClaimName } = spec;
  const options = spec.options ?? {};
  const existing = await deps.repository.findByProviderId(providerId);

  if (!existing) {
    const oidcConfig = await deps.writer.buildNewConfig({
      issuer,
      clientId,
      clientSecret,
      rolesClaimName: rolesClaimName ?? null,
    });
    const atCreate: SeedOptionsAtCreate = options;
    try {
      const row = await deps.writer.createProvider(
        { providerId, organizationId, issuer, domain, rolesClaimName: rolesClaimName ?? null, ...atCreate },
        oidcConfig,
      );
      return { row, status: 'created' };
    } catch (error) {
      // Replicas boot together; the one that loses the providerId race leaves the rest to the winner.
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  // a secret from another pepper cannot be compared, so the plan reads the row as one with no stored config
  const comparable = deps.writer.hasReadableSecret(existing) ? existing : { ...existing, oidcConfig: null };
  const plan = deps.writer.planUpdate(comparable, { issuer, clientId, clientSecret, rolesClaimName }, domain);
  // a plain stored secret is the same value to planUpdate, so the seed asks for the rewrite itself
  if (!plan.configChanged && deps.writer.hasEncryptedSecret(existing)) {
    if (!Object.values(optionDiffers).some((differs) => differs(existing, options))) {
      return { row: existing, status: 'unchanged' };
    }
    // an option write resets no domain verification and unlinks no account
    const row = requireUnchanged(await deps.repository.updateIfUnchanged(existing, options));
    return { row, status: 'updated' };
  }

  // A new domain is unverified until the step after this one, and an unverified provider is never enabled.
  const state = plan.domainChanged
    ? { enabled: false, required: false }
    : { enabled: existing.enabled, required: existing.required };
  const row = await deps.writer.applyConfigChange(existing, plan, organizationId, { ...state, ...options });
  return { row, status: 'updated' };
}

// replicas boot together: the one whose guarded write loses reads the row again, and a second loss is an error
async function reconcileProviderWithOneRetry(deps: SsoProviderSeedDeps, spec: SsoProviderSeedSpec, providerId: string) {
  try {
    return await reconcileProvider(deps, spec, providerId);
  } catch (error) {
    if (!(error instanceof ConflictException)) throw error;
    return reconcileProvider(deps, spec, providerId);
  }
}
