import { NotFoundException } from '@nestjs/common';
import { type RbacService } from '@repo/auth/rbac';
import { isUniqueViolation } from '@repo/database';
import { z } from 'zod';
import { normalizeOrganizationSsoDomain, ssoProviderIdForOrganization } from './organization-sso-provider.writer';
import {
  reconcileSeededSsoProvider,
  type SsoProviderSeedDeps,
  type SsoProviderSeedOptionKey,
  type SsoProviderSeedOptions,
} from './sso-provider-seed';
import { type SsoRoleMappingsRepository } from './sso-role-mapping.repository';

const emptyToUndefined = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const optionalText = z.preprocess(emptyToUndefined, z.string().trim().optional());

const roleMappingsJson = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .transform((raw, ctx): unknown => {
      try {
        return JSON.parse(raw);
      } catch {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must be a JSON object' });
        return z.NEVER;
      }
    })
    .pipe(z.record(z.string().trim().min(1), z.string().trim().min(1)))
    .optional(),
);

const requiredWithIssuer = z.preprocess(
  emptyToUndefined,
  z.string({ required_error: 'is required when HYDRAOS_BOOTSTRAP_SSO_ISSUER is set' }).trim(),
);

/** The variable that sets each provider option. An unset or empty variable keeps the stored value. */
const OPERATOR_SSO_OPTION_ENV: Record<SsoProviderSeedOptionKey, string> = {
  exactDomain: 'HYDRAOS_BOOTSTRAP_SSO_EXACT_DOMAIN',
  defaultRoleId: 'HYDRAOS_BOOTSTRAP_SSO_DEFAULT_ROLE',
};

const OperatorSsoSwitchSchema = z.object({
  HYDRAOS_BOOTSTRAP_SSO_ISSUER: optionalText,
  HYDRAOS_BOOTSTRAP_SSO_ROLE_MAPPINGS: optionalText,
});

const OperatorSsoEnvSchema = z
  .object({
    HYDRAOS_BOOTSTRAP_SSO_ISSUER: requiredWithIssuer,
    HYDRAOS_BOOTSTRAP_SSO_CLIENT_ID: requiredWithIssuer,
    HYDRAOS_BOOTSTRAP_SSO_CLIENT_SECRET: requiredWithIssuer,
    HYDRAOS_BOOTSTRAP_SSO_DOMAIN: requiredWithIssuer,
    HYDRAOS_OPERATOR_ORG_ID: requiredWithIssuer,
    HYDRAOS_BOOTSTRAP_SSO_ROLES_CLAIM: optionalText,
    HYDRAOS_BOOTSTRAP_SSO_ROLE_MAPPINGS: roleMappingsJson,
    HYDRAOS_BOOTSTRAP_SSO_EXACT_DOMAIN: z.preprocess(
      emptyToUndefined,
      z
        .enum(['true', 'false'])
        .transform((value) => value === 'true')
        .optional(),
    ),
    HYDRAOS_BOOTSTRAP_SSO_DEFAULT_ROLE: optionalText,
  })
  .transform((env) => ({
    mode: 'provider' as const,
    organizationId: env.HYDRAOS_OPERATOR_ORG_ID,
    issuer: env.HYDRAOS_BOOTSTRAP_SSO_ISSUER,
    clientId: env.HYDRAOS_BOOTSTRAP_SSO_CLIENT_ID,
    clientSecret: env.HYDRAOS_BOOTSTRAP_SSO_CLIENT_SECRET,
    domain: env.HYDRAOS_BOOTSTRAP_SSO_DOMAIN,
    rolesClaimName: env.HYDRAOS_BOOTSTRAP_SSO_ROLES_CLAIM,
    roleMappings: env.HYDRAOS_BOOTSTRAP_SSO_ROLE_MAPPINGS ?? {},
    exactDomain: env.HYDRAOS_BOOTSTRAP_SSO_EXACT_DOMAIN,
    defaultRoleSlug: env.HYDRAOS_BOOTSTRAP_SSO_DEFAULT_ROLE,
  }));

const OperatorSsoMappingsEnvSchema = z
  .object({
    HYDRAOS_OPERATOR_ORG_ID: z.preprocess(
      emptyToUndefined,
      z.string({ required_error: 'is required when HYDRAOS_BOOTSTRAP_SSO_ROLE_MAPPINGS is set' }).trim(),
    ),
    HYDRAOS_BOOTSTRAP_SSO_ROLE_MAPPINGS: roleMappingsJson,
  })
  .transform((env) => ({
    mode: 'mappings' as const,
    organizationId: env.HYDRAOS_OPERATOR_ORG_ID,
    roleMappings: env.HYDRAOS_BOOTSTRAP_SSO_ROLE_MAPPINGS ?? {},
  }));

type OperatorSsoProviderConfig = z.infer<typeof OperatorSsoEnvSchema>;
export type OperatorSsoMappingsConfig = z.infer<typeof OperatorSsoMappingsEnvSchema>;
export type OperatorSsoConfig = OperatorSsoProviderConfig | OperatorSsoMappingsConfig;

/** Returns null when the seed is off. Role mappings with no issuer give the mode that writes mappings only and never the provider. */
export function parseOperatorSsoEnv(env: NodeJS.ProcessEnv): OperatorSsoConfig | null {
  const { HYDRAOS_BOOTSTRAP_SSO_ISSUER: issuer, HYDRAOS_BOOTSTRAP_SSO_ROLE_MAPPINGS: mappings } =
    OperatorSsoSwitchSchema.parse(env);
  if (!issuer && !mappings) return null;
  const parsed = issuer ? OperatorSsoEnvSchema.safeParse(env) : OperatorSsoMappingsEnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`).join('; ');
    throw new Error(`Invalid operator SSO environment: ${problems}`);
  }
  if (parsed.data.mode === 'mappings' && Object.keys(parsed.data.roleMappings).length === 0) return null;
  return parsed.data;
}

export const OPERATOR_SSO_SEEDED_ROLE_MAPPINGS = 'OPERATOR_SSO_SEEDED_ROLE_MAPPINGS';

/** The role mappings of an environment with no issuer, or null. Never throws: the boot seed reports an invalid environment. */
export function operatorSsoMappingsFromEnv(env: NodeJS.ProcessEnv = process.env): OperatorSsoMappingsConfig | null {
  try {
    const config = parseOperatorSsoEnv(env);
    return config?.mode === 'mappings' ? config : null;
  } catch {
    return null;
  }
}

export interface OperatorSsoSeedDeps extends SsoProviderSeedDeps {
  roleMappings: Pick<SsoRoleMappingsRepository, 'findAllForProvider' | 'upsert'>;
  rbac: Pick<RbacService, 'listOrganizationRoles' | 'getRoleById' | 'withOwnerLock'>;
  organizationExists: (organizationId: string) => Promise<boolean>;
  logger: { log(message: string): void; warn(message: string): void };
}

export type OperatorSsoSeedResult =
  | { status: 'disabled' }
  | { status: 'created-elsewhere'; providerId: string }
  | { status: 'provider-missing'; providerId: string }
  | { status: 'mappings-only'; providerId: string; mappingsWritten: string[]; mappingsSkipped: string[] }
  | {
      status: 'created' | 'updated' | 'unchanged';
      providerId: string;
      domainVerified: boolean;
      mappingsWritten: string[];
      mappingsSkipped: string[];
    };

export async function seedOperatorSso(
  deps: OperatorSsoSeedDeps,
  env: NodeJS.ProcessEnv = process.env,
): Promise<OperatorSsoSeedResult> {
  const config = parseOperatorSsoEnv(env);
  if (!config) return { status: 'disabled' };
  if (config.mode === 'mappings') return seedRoleMappingsOnly(deps, config);

  const { organizationId } = config;
  const providerId = ssoProviderIdForOrganization(organizationId);
  const domain = normalizeOrganizationSsoDomain(config.domain);

  if (!(await deps.organizationExists(organizationId))) {
    throw new Error(`Operator organization ${organizationId} does not exist yet`);
  }

  // a bad default role fails here, before any provider write
  const defaultRoleId = await resolveDefaultRoleId(deps, config);
  const options: SsoProviderSeedOptions = {
    ...(config.exactDomain !== undefined ? { exactDomain: config.exactDomain } : {}),
    ...(defaultRoleId !== undefined ? { defaultRoleId } : {}),
  };

  const outcome = await reconcileSeededSsoProvider(deps, {
    organizationId,
    issuer: config.issuer,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    domain,
    rolesClaimName: config.rolesClaimName,
    options,
  });
  if (outcome.status === 'created-elsewhere') {
    deps.logger.log(`Operator SSO provider ${providerId} was created by another replica; nothing to do`);
    return { status: 'created-elsewhere', providerId };
  }
  const { status, domainVerified } = outcome;

  const mappings = await reconcileRoleMappings(deps, config, providerId);
  const { written, skipped } = mappings;

  const optionsSet = config.exactDomain !== undefined || config.defaultRoleSlug !== undefined;
  const optionsPart = optionsSet
    ? ` exactDomain=${config.exactDomain ?? 'kept'} defaultRole=${config.defaultRoleSlug ?? 'kept'}`
    : '';
  deps.logger.log(
    `Operator SSO provider ${providerId} ${status} org=${organizationId} issuer=${config.issuer} domain=${domain}` +
      ` domainVerified=${domainVerified}${optionsPart} ${mappingsLog(mappings)}`,
  );

  return { status, providerId, domainVerified, mappingsWritten: written, mappingsSkipped: skipped };
}

async function seedRoleMappingsOnly(
  deps: OperatorSsoSeedDeps,
  config: OperatorSsoMappingsConfig,
): Promise<OperatorSsoSeedResult> {
  const providerId = ssoProviderIdForOrganization(config.organizationId);
  if (!(await deps.repository.findByProviderId(providerId))) {
    deps.logger.warn(
      `Operator SSO role mappings not written: provider ${providerId} does not exist.` +
        ' Its create through the API writes them, and so does the next start after it',
    );
    return { status: 'provider-missing', providerId };
  }

  const { written, skipped } = await writeOperatorSsoRoleMappings(deps, config, providerId);
  return { status: 'mappings-only', providerId, mappingsWritten: written, mappingsSkipped: skipped };
}

/** Writes the role mappings of the environment for a provider that exists. The boot seed and the create of the operator provider share it. */
export async function writeOperatorSsoRoleMappings(
  deps: Pick<OperatorSsoSeedDeps, 'roleMappings' | 'rbac' | 'logger'>,
  config: OperatorSsoMappingsConfig,
  providerId: string,
) {
  const mappings = await reconcileRoleMappings(deps, config, providerId);
  deps.logger.log(
    `Operator SSO role mappings of provider ${providerId} org=${config.organizationId} ${mappingsLog(mappings)}`,
  );
  return mappings;
}

const mappingsLog = (mappings: { written: string[]; skipped: string[]; roles: string[] }) =>
  `mappingsWritten=[${mappings.written.join(',')}] mappingsSkipped=[${mappings.skipped.join(',')}]` +
  ` mappingRoles=[${mappings.roles.join(',')}]`;

interface SeedRole {
  slug: string;
  organizationId: string | null;
}

function findRoleBySlug<Role extends SeedRole>(roles: Role[], organizationId: string, slug: string): Role | undefined {
  return (
    roles.find((candidate) => candidate.slug === slug && candidate.organizationId === organizationId) ??
    roles.find((candidate) => candidate.slug === slug)
  );
}

async function resolveDefaultRoleId(
  deps: OperatorSsoSeedDeps,
  config: OperatorSsoProviderConfig,
): Promise<string | undefined> {
  const slug = config.defaultRoleSlug;
  if (slug === undefined) return undefined;

  const variable = OPERATOR_SSO_OPTION_ENV.defaultRoleId;
  const roles = await deps.rbac.listOrganizationRoles(config.organizationId);
  const role = findRoleBySlug(roles, config.organizationId, slug);
  if (!role) {
    throw new Error(`${variable} "${slug}" is not a role of the operator organization`);
  }
  if (role.isOwnerCapable) {
    throw new Error(`${variable} "${slug}" is owner-capable; SSO cannot give it by default`);
  }
  return role.id;
}

async function reconcileRoleMappings(
  deps: Pick<OperatorSsoSeedDeps, 'roleMappings' | 'rbac' | 'logger'>,
  config: Pick<OperatorSsoConfig, 'organizationId' | 'roleMappings'>,
  providerId: string,
) {
  const written: string[] = [];
  const skipped: string[] = [];
  const roles: string[] = [];
  const entries = Object.entries(config.roleMappings);
  if (entries.length === 0) return { written, skipped, roles };

  const { organizationId } = config;
  const candidates = await deps.rbac.listOrganizationRoles(organizationId);
  const current = await deps.roleMappings.findAllForProvider(providerId);

  for (const [externalValue, slug] of entries) {
    const skip = (reason: string) => {
      deps.logger.warn(`Operator SSO role mapping ${externalValue} skipped: ${reason}`);
      skipped.push(externalValue);
    };
    const noRole = `no role with slug "${slug}"`;
    const ownerCapable = `role "${slug}" is owner-capable`;
    const role = findRoleBySlug(candidates, organizationId, slug);
    if (!role) {
      skip(noRole);
      continue;
    }
    if (role.isOwnerCapable) {
      skip(ownerCapable);
      continue;
    }
    const unchanged = current.some(
      (mapping) => mapping.externalValue === externalValue && mapping.internalRoleId === role.id,
    );
    if (unchanged) continue;
    let refusal: string | null;
    try {
      // the lock of every other role grant, taken for each write: a unique violation aborts only its own transaction
      refusal = await deps.rbac.withOwnerLock(organizationId, async (tx) => {
        // the row read under the lock decides: an edit of the role can land after the list above
        const locked = await deps.rbac.getRoleById(role.id, organizationId, tx).catch((error: unknown) => {
          if (error instanceof NotFoundException) return null;
          throw error;
        });
        if (!locked) return noRole;
        if (locked.isOwnerCapable) return ownerCapable;
        await deps.roleMappings.upsert(providerId, externalValue, role.id, tx);
        return null;
      });
    } catch (error) {
      // replicas boot together and write the same pairs; the one that loses the insert leaves the row
      if (isUniqueViolation(error)) continue;
      // the rows of the earlier entries exist, so a log line must name them before the failure leaves
      deps.logger.warn(
        `Operator SSO role mappings of provider ${providerId} not all written: ${mappingsLog({ written, skipped, roles })}`,
      );
      throw error;
    }
    if (refusal) {
      skip(refusal);
      continue;
    }
    written.push(externalValue);
    // an organization role wins over the system role with the same slug, so the line names which one
    roles.push(`${externalValue}=${role.id}(${role.organizationId ? 'organization' : 'system'})`);
  }

  return { written, skipped, roles };
}
