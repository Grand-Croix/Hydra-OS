import { randomBytes } from 'node:crypto';

export const SSO_VERIFICATION_LABEL = '_hydraos-sso';
const VALUE_PREFIX = 'hydraos-sso-verification=';

export type SsoDomainVerificationStatus = 'verified' | 'pending' | 'superseded';

export const generateSsoVerificationToken = (): string => randomBytes(32).toString('hex');

const DNS_LABEL = /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/i;

export const ssoVerificationLabel = (env: NodeJS.ProcessEnv = process.env): string => {
  const configured = env.SSO_VERIFICATION_LABEL?.trim();
  if (!configured) return SSO_VERIFICATION_LABEL;
  if (!DNS_LABEL.test(configured)) {
    throw new Error(`SSO_VERIFICATION_LABEL holds ${JSON.stringify(configured)}, which is not a single DNS label`);
  }
  return configured;
};

export const assertSsoVerificationLabel = (env: NodeJS.ProcessEnv = process.env): void => {
  ssoVerificationLabel(env);
};

export const ssoVerificationRecordName = (domain: string, label: string = SSO_VERIFICATION_LABEL): string =>
  `${label}.${domain}`;

export const ssoVerificationRecordValue = (token: string): string => `${VALUE_PREFIX}${token}`;

/** Each TXT record arrives as chunks of at most 255 bytes that DNS clients must concatenate. */
export const txtRecordsProve = (records: readonly (readonly string[])[], token: string): boolean => {
  const expected = ssoVerificationRecordValue(token);
  return records.some((chunks) => chunks.join('').trim() === expected);
};

export const ssoDomainVerificationStatus = (row: {
  domainVerifiedAt: Date | null;
  domainSupersededAt: Date | null;
}): SsoDomainVerificationStatus => {
  if (row.domainVerifiedAt) return 'verified';
  return row.domainSupersededAt ? 'superseded' : 'pending';
};
