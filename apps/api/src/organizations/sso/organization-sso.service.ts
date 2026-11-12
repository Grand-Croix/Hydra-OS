import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { contract } from '@repo/api-client';
import { type AuthClient } from '@repo/auth';
import { RbacService } from '@repo/auth/rbac';
import { Prisma, type SsoProvider } from '@repo/database';
import {
  decryptSsoClientSecret,
  DEFAULT_OIDC_SCOPES,
  describeSsoDiscoveryError,
  domainMatches,
  encryptSsoClientSecret,
  ENTRA_EMAIL_VERIFIED_CLAIM,
  ENTRA_MULTI_TENANT_ISSUER_MESSAGE,
  generateSsoVerificationToken,
  isEntraIssuer,
  isUnsubstitutedEntraMultiTenantIssuer,
  ssoDomainVerificationStatus,
  ssoVerificationLabel,
  ssoVerificationRecordName,
  ssoVerificationRecordValue,
  txtRecordsProve,
  type SsoOidcDiscovery,
} from '@repo/sso';
import { AuthType } from 'src/auth/identity-context';
import { getSsoSecretPepper } from 'src/auth/sso-secret-pepper';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { LoggerService } from 'src/logger/logger.service';
import { getDomain } from 'tldts';
import { z } from 'zod';
import { CONSUMER_EMAIL_DOMAINS } from './consumer-email-domains';
import { OrganizationSsoRepository } from './organization-sso.repository';
import { SSO_DOMAIN_TXT_RESOLVER, SsoDomainTxtLookupError, type SsoDomainTxtResolver } from './sso-domain-txt-resolver';
import { SsoRoleMappingsRepository } from './sso-role-mapping.repository';

type UpsertOrganizationSsoProviderRequest = z.infer<typeof contract.upsertOrganizationSsoProvider.body>;
type VerifySsoDomainResult = z.infer<(typeof contract.verifyOrganizationSsoDomain.responses)[200]>;
type UpsertSsoRoleMappingRequest = z.infer<typeof contract.upsertSsoRoleMapping.body>;
type SsoRoleMappingResult = z.infer<(typeof contract.listSsoRoleMappings.responses)[200]>[number];
type TestSsoConnectionResult = z.infer<(typeof contract.testOrganizationSsoConnection.responses)[200]>;
type TestSsoConnectionDiscoveryResult = TestSsoConnectionResult['discovery'];
type TestSsoConnectionRoleMappingResult = TestSsoConnectionResult['roleMapping'];

const UNVERIFIED_ENABLE_MESSAGE = 'Verify the domain before enabling or requiring SSO';

const StoredOidcConfigSchema = z
  .object({
    clientId: z.string(),
    clientSecret: z.string(),
    issuer: z.string().optional(),
  })
  .passthrough();

export function ssoProviderIdForOrganization(organizationId: string): string {
  return `org-${organizationId}`;
}

function buildOidcConfig(
  discovered: Awaited<ReturnType<SsoOidcDiscovery>>,
  creds: { clientId: string; clientSecret: string },
  extra?: { issuer?: string; base?: Record<string, unknown> | null; rolesClaimName?: string | null; entra?: boolean },
) {
  const readsIdToken = Boolean(extra?.rolesClaimName) || Boolean(extra?.entra);
  return {
    ...(extra?.base ?? {}),
    ...(extra?.issuer ? { issuer: extra.issuer } : {}),
    clientId: creds.clientId,
    clientSecret: creds.clientSecret,
    skipDiscovery: true,
    // Always wins over any scopes carried forward in `extra.base` (e.g. a prior offline_access).
    scopes: [...DEFAULT_OIDC_SCOPES],
    discoveryEndpoint: discovered.discoveryEndpoint,
    authorizationEndpoint: discovered.authorizationEndpoint,
    tokenEndpoint: discovered.tokenEndpoint,
    jwksEndpoint: discovered.jwksEndpoint,
    // A configured roles claim (e.g. Cognito's cognito:groups) often lives only in the ID token, so
    // omit userInfoEndpoint to force @better-auth/sso to read mapping.extraFields from it instead.
    userInfoEndpoint: readsIdToken ? undefined : discovered.userInfoEndpoint,
    tokenEndpointAuthentication: discovered.tokenEndpointAuthentication,
    // better-auth only forwards fields named in `mapping.extraFields` to provisionUser's userInfo;
    // id/email/name repeat its own unmapped defaults, required whenever `mapping` is set at all.
    mapping: readsIdToken
      ? {
          id: 'sub',
          email: 'email',
          name: 'name',
          ...(extra?.entra ? { emailVerified: ENTRA_EMAIL_VERIFIED_CLAIM } : {}),
          ...(extra?.rolesClaimName ? { extraFields: { [extra.rolesClaimName]: extra.rolesClaimName } } : {}),
        }
      : undefined,
  };
}

function serializeOidcConfig(issuer: string, config: ReturnType<typeof buildOidcConfig>): string {
  return JSON.stringify({
    issuer,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    authorizationEndpoint: config.authorizationEndpoint,
    tokenEndpoint: config.tokenEndpoint,
    tokenEndpointAuthentication: config.tokenEndpointAuthentication || 'client_secret_basic',
    jwksEndpoint: config.jwksEndpoint,
    discoveryEndpoint: config.discoveryEndpoint,
    mapping: config.mapping,
    scopes: config.scopes,
    userInfoEndpoint: config.userInfoEndpoint,
    overrideUserInfo: false,
  });
}

@Injectable()
export class OrganizationSsoService {
  private readonly ssoSecretPepper: string;

  constructor(
    private readonly repository: OrganizationSsoRepository,
    private readonly contextService: ContextService,
    @Inject('AUTH_CLIENT') private readonly authClient: AuthClient,
    @Inject('SSO_OIDC_DISCOVERY') private readonly discoverOidcConfig: SsoOidcDiscovery,
    @Inject(SSO_DOMAIN_TXT_RESOLVER) private readonly txtResolver: SsoDomainTxtResolver,
    @Logger(OrganizationSsoService.name) private readonly logger: LoggerService,
    private readonly roleMappings: SsoRoleMappingsRepository,
    private readonly rbacService: RbacService,
  ) {
    this.ssoSecretPepper = getSsoSecretPepper();
  }

  async checkSsoDomain(email: string): Promise<{ ssoAvailable: boolean }> {
    const domain = email.trim().toLowerCase().split('@')[1];
    if (!domain) return { ssoAvailable: false };
    const providers = await this.repository.findAllVerified();
    const matched = [...providers]
      .sort((a, b) => b.domain.length - a.domain.length)
      .find((provider) => domainMatches(domain, provider.domain));
    return { ssoAvailable: matched?.enabled ?? false };
  }

  async getProvider() {
    this.contextService.requirePermission('organization', 'configure-sso');
    const providerId = ssoProviderIdForOrganization(this.contextService.organizationId);
    const row = await this.repository.findByProviderId(providerId);
    if (!row) {
      throw new NotFoundException('No SSO provider is configured for this organization');
    }
    return this.toResponse(await this.withVerificationToken(row));
  }

  async upsertProvider(headers: HeadersInit, dto: UpsertOrganizationSsoProviderRequest) {
    this.contextService.requirePermission('organization', 'configure-sso');
    const organizationId = this.contextService.organizationId;
    const providerId = ssoProviderIdForOrganization(organizationId);
    const domain = dto.domain.trim().toLowerCase();

    if (CONSUMER_EMAIL_DOMAINS.has(domain)) {
      throw new BadRequestException('Consumer email domains cannot be used for organization SSO');
    }

    if (getDomain(domain, { allowPrivateDomains: true }) === null) {
      throw new BadRequestException('Public suffixes cannot be used for organization SSO');
    }

    const existing = await this.repository.findByProviderId(providerId);
    const verified = Boolean(existing?.domainVerifiedAt) && existing?.domain === domain;
    if (!verified && (dto.enabled === true || dto.required === true)) {
      throw new BadRequestException(UNVERIFIED_ENABLE_MESSAGE);
    }
    const required = verified ? (dto.required ?? existing?.required ?? false) : false;
    const enabled = verified ? (dto.enabled ?? existing?.enabled ?? false) : false;
    if (required && !enabled) {
      throw new BadRequestException('SSO sign-in must be enabled to require SSO');
    }

    const row = existing
      ? await this.updateExisting(existing, dto, domain, organizationId, { enabled, required })
      : await this.register(dto, domain, providerId, organizationId, headers);

    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `SSO provider ${providerId} configured domain=${domain} org=${organizationId} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );

    return this.toResponse(await this.withVerificationToken(row));
  }

  async deleteProvider() {
    this.contextService.requirePermission('organization', 'configure-sso');
    const organizationId = this.contextService.organizationId;
    const providerId = ssoProviderIdForOrganization(organizationId);

    const existing = await this.repository.findByProviderId(providerId);
    if (!existing) {
      throw new NotFoundException('No SSO provider is configured for this organization');
    }

    await this.repository.deleteWithLinkedAccounts(providerId);

    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `SSO provider ${providerId} deleted org=${organizationId} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );

    return { success: true as const };
  }

  private async register(
    dto: UpsertOrganizationSsoProviderRequest,
    domain: string,
    providerId: string,
    organizationId: string,
    headers: HeadersInit,
  ) {
    if (!dto.clientSecret) {
      throw new BadRequestException('clientSecret is required when configuring SSO for the first time');
    }
    this.assertHttpsIssuer(dto.issuer);

    const discovered = await this.discoverOrReject(dto.issuer);

    const oidcConfig = buildOidcConfig(
      discovered,
      {
        clientId: dto.clientId,
        clientSecret: encryptSsoClientSecret(this.ssoSecretPepper, dto.clientSecret),
      },
      { rolesClaimName: dto.rolesClaimName ?? null, entra: isEntraIssuer(dto.issuer) },
    );

    const identity = this.contextService.identity;
    try {
      if (identity?.authType === AuthType.ApiKey) {
        return await this.repository.create({
          providerId,
          userId: identity.user.id,
          issuer: dto.issuer,
          domain,
          oidcConfig: serializeOidcConfig(dto.issuer, oidcConfig),
          organizationId,
          enabled: false,
          required: false,
          domainVerificationToken: generateSsoVerificationToken(),
          rolesClaimName: dto.rolesClaimName ?? null,
        });
      }
      await this.authClient.api.registerSSOProvider({
        body: { providerId, issuer: dto.issuer, domain, oidcConfig },
        headers,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An SSO provider is already configured for this organization');
      }
      throw error;
    }

    try {
      return await this.repository.update(providerId, {
        organizationId,
        enabled: false,
        required: false,
        domainVerificationToken: generateSsoVerificationToken(),
        rolesClaimName: dto.rolesClaimName ?? null,
      });
    } catch (error) {
      await this.repository.delete(providerId).catch((rollbackError) => {
        this.logger.error(`Failed to roll back orphaned SSO provider ${providerId}: ${getErrorMessage(rollbackError)}`);
      });
      throw error;
    }
  }

  private async updateExisting(
    existing: SsoProvider,
    dto: UpsertOrganizationSsoProviderRequest,
    domain: string,
    organizationId: string,
    state: { enabled: boolean; required: boolean },
  ) {
    const stored = this.parseStoredConfig(existing.oidcConfig);
    const clientSecret = dto.clientSecret ?? stored?.clientSecret;
    if (!clientSecret) {
      throw new BadRequestException('clientSecret is required because no stored secret is available for this provider');
    }

    // Only a genuinely new issuer value is held to the HTTPS rule. A stored non-HTTPS issuer (e.g. this
    // MR's local-Dex dev fixture) must stay editable for every other field without being re-rejected.
    const issuerChanged = dto.issuer !== existing.issuer;
    if (issuerChanged) {
      this.assertHttpsIssuer(dto.issuer);
    }

    // Omitted keeps the stored value (same convention as clientSecret above); explicit null clears it.
    const rolesClaimName = dto.rolesClaimName !== undefined ? dto.rolesClaimName : existing.rolesClaimName;
    const domainChanged = domain !== existing.domain;
    const configChanged =
      issuerChanged ||
      domainChanged ||
      dto.clientId !== stored?.clientId ||
      clientSecret !== stored?.clientSecret ||
      // Must rewrite oidcConfig.mapping.extraFields too, which only the full rebuild path below does.
      rolesClaimName !== existing.rolesClaimName;

    if (!configChanged) {
      return this.repository.update(existing.providerId, { organizationId, ...state, rolesClaimName });
    }

    await this.requireOwnerForOwnerMappedProvider(existing.providerId, organizationId);

    const discovered = await this.discoverOrReject(dto.issuer);
    const write = {
      organizationId,
      ...state,
      rolesClaimName,
      issuer: dto.issuer,
      domain,
      oidcConfig: JSON.stringify(
        buildOidcConfig(
          discovered,
          { clientId: dto.clientId, clientSecret: encryptSsoClientSecret(this.ssoSecretPepper, clientSecret) },
          { issuer: dto.issuer, base: stored, rolesClaimName, entra: isEntraIssuer(dto.issuer) },
        ),
      ),
      ...(domainChanged
        ? {
            domainVerificationToken: generateSsoVerificationToken(),
            domainVerifiedAt: null,
            domainSupersededAt: null,
          }
        : {}),
    };

    return issuerChanged || domainChanged
      ? this.repository.updateAndUnlinkAccounts(existing.providerId, write)
      : this.repository.update(existing.providerId, write);
  }

  async verifyDomain(): Promise<VerifySsoDomainResult> {
    this.contextService.requirePermission('organization', 'configure-sso');
    const organizationId = this.contextService.organizationId;
    const providerId = ssoProviderIdForOrganization(organizationId);

    const found = await this.repository.findByProviderId(providerId);
    if (!found) {
      throw new NotFoundException('No SSO provider is configured for this organization');
    }
    const row = await this.withVerificationToken(found);
    const record = this.recordFor(row);
    if (row.domainVerifiedAt) {
      return { status: 'verified', ...record, reason: null, verifiedAt: row.domainVerifiedAt };
    }

    const outcome = await this.lookupProof(record.recordName, row.domainVerificationToken);
    if (outcome.status !== 'verified') {
      return { ...record, status: outcome.status, reason: outcome.reason, verifiedAt: null };
    }

    const verifiedAt = new Date();
    let count: number;
    try {
      count = await this.repository.markDomainVerified(providerId, row.domain, row.domainVerificationToken, verifiedAt);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Another organization verified this domain at the same moment. Try again.');
      }
      throw error;
    }
    if (count !== 1) {
      throw new ConflictException('The provider changed while verifying; try again');
    }

    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `SSO provider ${providerId} verified domain=${row.domain} org=${organizationId} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );
    return { status: 'verified', ...record, reason: null, verifiedAt };
  }

  async testConnection(): Promise<TestSsoConnectionResult> {
    this.contextService.requirePermission('organization', 'configure-sso');
    const organizationId = this.contextService.organizationId;
    const providerId = ssoProviderIdForOrganization(organizationId);

    const provider = await this.repository.findByProviderId(providerId);
    if (!provider) {
      throw new NotFoundException('No SSO provider is configured for this organization');
    }

    const discovery = await this.testDiscovery(provider.issuer);
    const roleMapping = await this.testRoleMapping(provider, organizationId);

    const overallStatus: TestSsoConnectionResult['overallStatus'] = discovery.ok ? 'ok' : 'discovery-failed';

    return { discovery, roleMapping, overallStatus };
  }

  /** Re-runs discovery live (never cached), reusing `discoverOrReject`'s own failure mapping so the
   *  two paths can never report a different reason for the same failure; reports instead of throwing. */
  private async testDiscovery(issuer: string): Promise<TestSsoConnectionDiscoveryResult> {
    try {
      await this.discoverOrReject(issuer);
      return { ok: true, error: null };
    } catch (error) {
      if (error instanceof BadRequestException) return { ok: false, error: error.message };
      throw error;
    }
  }

  private async testRoleMapping(
    provider: SsoProvider,
    organizationId: string,
  ): Promise<TestSsoConnectionRoleMappingResult> {
    const mappings = await this.roleMappings.findAllForProvider(provider.providerId);
    const claimNameConfigured = Boolean(provider.rolesClaimName);
    const mappingCount = mappings.length;

    const hasOwnerCapableMapping = await this.anyMappingOwnerCapable(mappings, organizationId);

    const status: TestSsoConnectionRoleMappingResult['status'] =
      !claimNameConfigured || mappingCount === 0
        ? 'not-configured'
        : provider.lastRoleSyncVerifiedAt
          ? 'configured-and-verified'
          : 'configured-untested';

    const resolvedRole = provider.lastRoleSyncResolvedRoleId
      ? await this.rbacService.getRoleById(provider.lastRoleSyncResolvedRoleId, organizationId).catch(() => null)
      : null;

    return {
      claimNameConfigured,
      mappingCount,
      hasOwnerCapableMapping,
      status,
      lastVerifiedAt: provider.lastRoleSyncVerifiedAt,
      lastResolvedRoleName: resolvedRole?.name ?? null,
    };
  }

  private async lookupProof(
    recordName: string,
    token: string | null,
  ): Promise<{ status: 'verified' } | { status: 'pending' | 'failed'; reason: string }> {
    try {
      const records = await this.txtResolver.resolveTxt(recordName);
      if (token && txtRecordsProve(records, token)) return { status: 'verified' };
      return {
        status: 'pending',
        reason:
          records.length === 0
            ? `No TXT record was found at ${recordName}. DNS changes can take a few minutes to propagate.`
            : `A TXT record exists at ${recordName} but none carries the expected value.`,
      };
    } catch (error) {
      if (error instanceof SsoDomainTxtLookupError && error.kind === 'not-found') {
        return {
          status: 'pending',
          reason: `No TXT record was found at ${recordName}. DNS changes can take a few minutes to propagate.`,
        };
      }
      this.logger.warn(`SSO domain TXT lookup failed for ${recordName}: ${getErrorMessage(error)}`);
      return {
        status: 'failed',
        reason:
          error instanceof SsoDomainTxtLookupError
            ? `${error.message}. Try again shortly.`
            : 'The DNS lookup failed. Try again shortly.',
      };
    }
  }

  private async withVerificationToken(row: SsoProvider): Promise<SsoProvider & { domainVerificationToken: string }> {
    if (row.domainVerificationToken) return { ...row, domainVerificationToken: row.domainVerificationToken };
    const updated = await this.repository.update(row.providerId, {
      domainVerificationToken: generateSsoVerificationToken(),
    });
    if (!updated.domainVerificationToken) throw new Error('SSO verification token was not persisted');
    return { ...updated, domainVerificationToken: updated.domainVerificationToken };
  }

  private recordFor(row: SsoProvider & { domainVerificationToken: string }) {
    return {
      recordName: ssoVerificationRecordName(row.domain, ssoVerificationLabel()),
      recordValue: ssoVerificationRecordValue(row.domainVerificationToken),
    };
  }

  private assertHttpsIssuer(issuer: string): void {
    if (!issuer.startsWith('https://')) {
      throw new BadRequestException('OIDC issuer must use HTTPS');
    }
  }

  private async discoverOrReject(issuer: string) {
    // Microsoft's multi-tenant discovery docs return an unsubstituted `{tenantid}` issuer,
    // which always fails validation below — reject with the actionable fix up front.
    if (isUnsubstitutedEntraMultiTenantIssuer(issuer)) {
      throw new BadRequestException(ENTRA_MULTI_TENANT_ISSUER_MESSAGE);
    }
    try {
      return await this.discoverOidcConfig(issuer);
    } catch (error) {
      this.logger.warn(`OIDC discovery failed for issuer ${issuer}: ${getErrorMessage(error)}`);
      throw new BadRequestException(
        describeSsoDiscoveryError(error) ??
          'Could not discover the OIDC configuration for this issuer. Verify the issuer URL points to a reachable OIDC provider.',
      );
    }
  }

  private actorIsOwnerCapable(): boolean {
    return this.rbacService.isOwnerCapable(this.contextService.identity?.permissions ?? []);
  }

  private async anyMappingOwnerCapable(
    mappings: readonly { internalRoleId: string }[],
    organizationId: string,
  ): Promise<boolean> {
    const roleIds = [...new Set(mappings.map((mapping) => mapping.internalRoleId))];
    for (const roleId of roleIds) {
      const role = await this.rbacService.getRoleById(roleId, organizationId).catch(() => null);
      if (role?.isOwnerCapable) return true;
    }
    return false;
  }

  private async requireOwnerForOwnerMappedProvider(providerId: string, organizationId: string): Promise<void> {
    if (this.actorIsOwnerCapable()) return;
    const mappings = await this.roleMappings.findAllForProvider(providerId);
    if (await this.anyMappingOwnerCapable(mappings, organizationId)) {
      throw new ForbiddenException(
        'Only an owner can change the identity provider, client credentials, domain, or roles claim while a role mapping grants an owner-capable role',
      );
    }
  }

  private parseStoredConfig(raw: string | null) {
    if (!raw) return null;
    const parsed = StoredOidcConfigSchema.parse(JSON.parse(raw));
    return { ...parsed, clientSecret: decryptSsoClientSecret(this.ssoSecretPepper, parsed.clientSecret) };
  }

  private toResponse(row: SsoProvider & { domainVerificationToken: string }) {
    const stored = this.parseStoredConfig(row.oidcConfig);
    return {
      providerId: row.providerId,
      issuer: row.issuer,
      domain: row.domain,
      clientId: stored?.clientId ?? '',
      enabled: row.enabled,
      required: row.required,
      rolesClaimName: row.rolesClaimName,
      domainVerification: {
        status: ssoDomainVerificationStatus(row),
        ...this.recordFor(row),
        verifiedAt: row.domainVerifiedAt,
      },
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async listRoleMappings(): Promise<SsoRoleMappingResult[]> {
    this.contextService.requirePermission('organization', 'configure-sso');
    const organizationId = this.contextService.organizationId;
    const providerId = ssoProviderIdForOrganization(organizationId);

    const provider = await this.repository.findByProviderId(providerId);
    if (!provider) {
      throw new NotFoundException('No SSO provider is configured for this organization');
    }

    const mappings = await this.roleMappings.findAllForProvider(providerId);
    return mappings.map((mapping) => this.toMappingResponse(mapping));
  }

  async upsertRoleMapping(dto: UpsertSsoRoleMappingRequest): Promise<SsoRoleMappingResult> {
    this.contextService.requirePermission('organization', 'configure-sso');
    const organizationId = this.contextService.organizationId;
    const providerId = ssoProviderIdForOrganization(organizationId);

    const provider = await this.repository.findByProviderId(providerId);
    if (!provider) {
      throw new NotFoundException('No SSO provider is configured for this organization');
    }

    const role = await this.rbacService.getRoleById(dto.internalRoleId, organizationId);
    if (role.isOwnerCapable && !this.actorIsOwnerCapable()) {
      throw new ForbiddenException('Only an owner can map an external role-claim value to an owner-capable role');
    }

    const externalValue = dto.externalValue.trim();
    const mapping = await this.roleMappings.upsert(providerId, externalValue, dto.internalRoleId);

    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `SSO role mapping ${providerId}:${externalValue} -> role=${dto.internalRoleId} org=${organizationId} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );

    return this.toMappingResponse(mapping);
  }

  async deleteRoleMapping(mappingId: string): Promise<{ success: true }> {
    this.contextService.requirePermission('organization', 'configure-sso');
    const organizationId = this.contextService.organizationId;
    const providerId = ssoProviderIdForOrganization(organizationId);

    const existing = await this.roleMappings.findByIdForProvider(mappingId, providerId);
    if (!existing) {
      throw new NotFoundException('SSO role mapping not found');
    }

    await this.roleMappings.delete(mappingId);

    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `SSO role mapping ${mappingId} (${providerId}:${existing.externalValue}) deleted org=${organizationId} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );

    return { success: true };
  }

  private toMappingResponse(mapping: {
    id: string;
    externalValue: string;
    internalRoleId: string;
    internalRole?: { name: string } | null;
    createdAt: Date;
    updatedAt: Date;
  }): SsoRoleMappingResult {
    return {
      id: mapping.id,
      externalValue: mapping.externalValue,
      internalRoleId: mapping.internalRoleId,
      internalRoleName: mapping.internalRole?.name ?? '',
      createdAt: mapping.createdAt,
      updatedAt: mapping.updatedAt,
    };
  }
}
