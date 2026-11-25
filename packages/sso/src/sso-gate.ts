import type { PrismaClient, SsoProvider } from '@repo/database';
import { APIError } from 'better-auth/api';
import { z } from 'zod';

import type { FindVerificationValue } from './sso-required-gate.ts';

const SignInSsoBodySchema = z.object({
  email: z.string().optional(),
  providerId: z.string().optional(),
  domain: z.string().optional(),
  organizationSlug: z.string().optional(),
  requestSignUp: z.boolean().optional(),
});

const RequestBodySchema = z.record(z.unknown());

const SsoCallbackParamsSchema = z.object({
  providerId: z.string(),
});

const SharedCallbackQuerySchema = z.object({
  state: z.string().optional(),
});

/** Only the one field this gate reads; better-auth's own state payload carries more (callbackURL, codeVerifier, …). */
const SsoStateValueSchema = z
  .object({
    ssoProviderId: z.string().optional(),
  })
  .passthrough();

export interface SsoDomainRule {
  domain: string;
  exactDomain: boolean;
}

export const domainMatches = (searchDomain: string, rule: SsoDomainRule): boolean => {
  const search = searchDomain.trim().toLowerCase();
  const domain = rule.domain.trim().toLowerCase();
  return search === domain || (!rule.exactDomain && search.endsWith(`.${domain}`));
};

const longestDomainFirst = (providers: SsoProvider[]): SsoProvider | null =>
  [...providers].sort((a, b) => b.domain.length - a.domain.length)[0] ?? null;

type SignInSsoBody = z.infer<typeof SignInSsoBodySchema>;

const signInSearchDomain = ({ email, domain }: SignInSsoBody): string | undefined => domain || email?.split('@')[1];

/** Prefers a verified claim: unverified claims may share a domain and must never shadow the owner's. */
const resolveSignInProvider = async (prismaClient: PrismaClient, body: SignInSsoBody): Promise<SsoProvider | null> => {
  if (body.providerId) {
    return prismaClient.ssoProvider.findUnique({ where: { providerId: body.providerId } });
  }
  const searchDomain = signInSearchDomain(body);
  if (!searchDomain) return null;
  const matches = (await prismaClient.ssoProvider.findMany()).filter((provider) =>
    domainMatches(searchDomain, provider),
  );
  return longestDomainFirst(matches.filter((provider) => provider.domainVerifiedAt)) ?? longestDomainFirst(matches);
};

const rejectUnavailable = (provider: SsoProvider | null): void => {
  if (provider && !provider.domainVerifiedAt) {
    throw new APIError('FORBIDDEN', { message: 'SSO domain has not been verified for this provider' });
  }
  if (provider && !provider.enabled) {
    throw new APIError('FORBIDDEN', { message: 'SSO sign-in is disabled for this provider' });
  }
};

export const rejectSsoSignUpRequest = (body: unknown): void => {
  const parsed = SignInSsoBodySchema.safeParse(body);
  if (parsed.success && parsed.data.requestSignUp) {
    throw new APIError('FORBIDDEN', { message: 'SSO sign-up is not available' });
  }
};

export const rejectSsoOrganizationSlugRequest = (body: unknown): void => {
  const parsed = SignInSsoBodySchema.safeParse(body);
  if (parsed.success && parsed.data.organizationSlug) {
    throw new APIError('FORBIDDEN', { message: 'SSO sign-in by organization slug is not supported' });
  }
};

/** Returns the provider to pin on a domain-routed request so better-auth cannot pick another claim. */
export const rejectUnavailableSsoSignIn = async (prismaClient: PrismaClient, body: unknown): Promise<string | null> => {
  const parsed = SignInSsoBodySchema.safeParse(body);
  if (!parsed.success) return null;
  const provider = await resolveSignInProvider(prismaClient, parsed.data);
  rejectUnavailable(provider);
  if (parsed.data.providerId) return null;
  if (provider) return provider.providerId;
  // better-auth would otherwise run its own suffix lookup, which ignores exactDomain
  if (signInSearchDomain(parsed.data)) {
    throw new APIError('NOT_FOUND', { message: 'No SSO provider is configured for this email domain' });
  }
  return null;
};

export const rejectUnavailableSsoCallback = async (prismaClient: PrismaClient, params: unknown): Promise<void> => {
  const parsed = SsoCallbackParamsSchema.safeParse(params);
  if (!parsed.success) return;
  rejectUnavailable(await prismaClient.ssoProvider.findUnique({ where: { providerId: parsed.data.providerId } }));
};

/** `state` is a signed, single-use, server-stored lookup key, not client content — peeking its ssoProviderId
 * here (non-destructive) is as safe as the per-provider path param. Security: the returned id stamps the session. */
export const rejectUnavailableSharedSsoCallback = async (
  prismaClient: PrismaClient,
  query: unknown,
  findVerificationValue: FindVerificationValue,
): Promise<string | null> => {
  const parsed = SharedCallbackQuerySchema.safeParse(query);
  if (!parsed.success || !parsed.data.state) return null;

  const verification = await findVerificationValue(parsed.data.state);
  if (!verification) return null;

  let stateValue: unknown;
  try {
    stateValue = JSON.parse(verification.value);
  } catch {
    return null;
  }

  const state = SsoStateValueSchema.safeParse(stateValue);
  if (!state.success || !state.data.ssoProviderId) return null;
  await rejectUnavailableSsoCallback(prismaClient, { providerId: state.data.ssoProviderId });
  return state.data.ssoProviderId;
};

export const pinSsoSignInProvider = (body: unknown, providerId: string): Record<string, unknown> => ({
  ...RequestBodySchema.catch({}).parse(body),
  providerId,
});
