import { isRecord } from '@repo/utils';

// one reading of REDFISH_TLS_VERIFY for the zone controller relay and telegraf-manager's direct bmc calls: on only for "true"
export function redfishTlsVerifyFrom(raw: string | undefined): boolean {
  return (raw ?? 'false').toLowerCase() === 'true';
}

const TLS_CERT_VERIFICATION_ERROR_CODES: ReadonlySet<string> = new Set([
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'CERT_UNTRUSTED',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

// node https puts the code on the error, undici's fetch on its cause
export function isTlsCertVerificationError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = 'code' in err ? err.code : isRecord(err.cause) ? err.cause['code'] : undefined;
  return typeof code === 'string' && TLS_CERT_VERIFICATION_ERROR_CODES.has(code);
}

export function redfishTlsVerificationFailureHint(host?: string): string {
  const target = host ? ` to BMC ${host}` : '';
  return (
    `Redfish TLS certificate verification failed${target}. ` +
    'Install a trusted CA on the BMC, or unset REDFISH_TLS_VERIFY to disable verification.'
  );
}
