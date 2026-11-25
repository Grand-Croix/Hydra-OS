export { withSsoClientSecretDecryption } from './client-secret-decryption.ts';
export {
  SSO_VERIFICATION_LABEL,
  assertSsoVerificationLabel,
  generateSsoVerificationToken,
  ssoDomainVerificationStatus,
  ssoVerificationLabel,
  ssoVerificationRecordName,
  ssoVerificationRecordValue,
  txtRecordsProve,
} from './domain-verification.ts';
export type { SsoDomainVerificationStatus } from './domain-verification.ts';
export {
  SSO_PROVISIONING_FAILED_CODE,
  SSO_PROVISIONING_FAILED_MESSAGE,
  assertSsoAccountCreationAllowed,
  createSsoProvisionUserAdapter,
} from './sso-account-gate.ts';
export type { SsoProvisionUser } from './sso-account-gate.ts';
export { createSsoOidcDiscovery } from './sso-discovery.ts';
export type { CreateSsoOidcDiscoveryOptions, SsoOidcDiscovery } from './sso-discovery.ts';
export {
  domainMatches,
  pinSsoSignInProvider,
  rejectSsoOrganizationSlugRequest,
  rejectSsoSignUpRequest,
  rejectUnavailableSharedSsoCallback,
  rejectUnavailableSsoCallback,
  rejectUnavailableSsoSignIn,
} from './sso-gate.ts';
export type { SsoDomainRule } from './sso-gate.ts';
export {
  DEFAULT_OIDC_SCOPES,
  ENTRA_EMAIL_VERIFIED_CLAIM,
  ENTRA_MULTI_TENANT_ISSUER_MESSAGE,
  describeSsoDiscoveryError,
  isEntraIssuer,
  isUnsubstitutedEntraMultiTenantIssuer,
} from './sso-oidc-compat.ts';
export {
  isBreakGlassAccount,
  rejectSsoRequiredPasswordAuth,
  rejectSsoRequiredPasswordReset,
  strictSsoProviderWhere,
} from './sso-required-gate.ts';
export type { FindVerificationValue, MemberRoleRow } from './sso-required-gate.ts';
export { extractClaimValues, resolveMappedRoleEntries, resolveMappedRoleIds } from './sso-role-mapping.ts';
export type { ResolvedSsoRoleMappingEntry, SsoRoleMappingEntry } from './sso-role-mapping.ts';
export { decryptSsoClientSecret, encryptSsoClientSecret, isEncryptedSsoClientSecret } from './sso-secret-crypto.ts';
