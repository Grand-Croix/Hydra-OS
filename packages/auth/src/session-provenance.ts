import { SSO_CALLBACK_PATH } from '@repo/api-client';
import { z } from 'zod';

export const SSO_PROVIDER_CALLBACK_PATHS: ReadonlySet<string> = new Set([
  '/sso/callback/:providerId',
  '/sso/saml2/callback/:providerId',
  '/sso/saml2/sp/acs/:providerId',
]);

// stricter than the callback gate's params schema in @repo/sso: an empty id stamps nothing
const providerParamsSchema = z.object({ providerId: z.string().min(1) });

export interface SessionCreationRequest {
  path?: string;
  params?: unknown;
  context: object;
}

/** The SSO provider that creates a session, or `null` when the request is not an SSO callback. */
export function resolveSessionSsoProviderId(
  request: SessionCreationRequest | null | undefined,
  sharedCallbackProviderId: (authContext: object) => string | undefined,
): string | null {
  if (!request?.path) return null;
  if (request.path === SSO_CALLBACK_PATH) return sharedCallbackProviderId(request.context) ?? null;
  if (!SSO_PROVIDER_CALLBACK_PATHS.has(request.path)) return null;
  const params = providerParamsSchema.safeParse(request.params);
  return params.success ? params.data.providerId : null;
}
