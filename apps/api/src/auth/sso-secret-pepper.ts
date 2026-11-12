/** Single source for the SSO client-secret encryption pepper, read directly from `process.env` like
 *  `deriveConfiguredOrigins` — instead of each consumer injecting `ConfigService` for the same var. */
export function getSsoSecretPepper(env: NodeJS.ProcessEnv = process.env): string {
  const pepper = env.BETTER_AUTH_SECRET;
  if (!pepper) {
    throw new Error('Configuration key "BETTER_AUTH_SECRET" does not exist');
  }
  return pepper;
}
