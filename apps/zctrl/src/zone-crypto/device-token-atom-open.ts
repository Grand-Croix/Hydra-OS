import { z } from 'zod';

import { getLogger } from '../logger/logger.service';

import { forwardedSecretSchema, openForwardedSecret } from './device-secret-open';
import { getActiveZoneCryptoSnapshot } from './zone-crypto.service';

// The hub also seals server_token atoms, but nothing on the zone controller reads them since the ubuntu
// rescue os was removed.
export type DeviceTokenAtomDomain = 'deploy_token';

// DeviceSecret purpose the hub seals the deploy_token atom under (kind TOKEN); a mismatch means a cross-purpose substitution.
const DEPLOY_TOKEN_PURPOSE = 'DEPLOYMENT_OS';

export interface DeviceTokenAtomExpectation {
  deviceId: string;
  domain: DeviceTokenAtomDomain;
  jobId?: string;
}

/** Without zone crypto the zone controller can neither open the atom nor seal the render request a refetch needs, so callers skip the fetch (keeping any cached atom) instead of deleting it and enqueueing a futile render. */
export function canFetchDeviceTokenAtom(expected: DeviceTokenAtomExpectation): boolean {
  if (getActiveZoneCryptoSnapshot() !== null) return true;
  void getLogger().error(
    `Skipped ${expected.domain} atom fetch for device ${expected.deviceId} (reason=bridge_not_enrolled); zone crypto not loaded`,
    { jobId: expected.jobId },
  );
  return false;
}

/** Sealed-only: the hub seals every token atom to the zone key, so plaintext or an unopenable atom is a cache miss (null). */
export function resolveDeviceTokenAtom<T>(
  value: unknown,
  plaintextSchema: z.ZodType<T, z.ZodTypeDef, unknown>,
  expected: DeviceTokenAtomExpectation,
): T | null {
  const reject = (reason: string): null => {
    void getLogger().warning(
      `Rejected ${expected.domain} atom for device ${expected.deviceId} (reason=${reason}); treating as cache miss`,
      { jobId: expected.jobId },
    );
    return null;
  };

  const sealed = forwardedSecretSchema.safeParse(value);
  if (!sealed.success) return reject('not_sealed');
  const blob = sealed.data;
  // openForwardedSecret only checks the AAD, so the device/purpose/kind binding is enforced here.
  if (blob.deviceId !== expected.deviceId) return reject('device_mismatch');
  if (blob.purpose !== DEPLOY_TOKEN_PURPOSE) return reject('purpose_mismatch');
  if (blob.kind !== 'TOKEN') return reject('kind_mismatch');

  let opened: Record<string, string>;
  try {
    opened = openForwardedSecret(blob);
  } catch {
    return reject('open_failed');
  }
  const inner = plaintextSchema.safeParse(opened);
  return inner.success ? inner.data : reject('plaintext_invalid');
}

/** Atom-fetcher value schema: a failed resolve fails validation, so getAtom deletes the atom and renders a fresh one. */
export function deviceTokenAtomValueSchema<T>(
  plaintextSchema: z.ZodType<T, z.ZodTypeDef, unknown>,
  expected: DeviceTokenAtomExpectation,
): z.ZodType<T, z.ZodTypeDef, unknown> {
  return z.unknown().transform((value, ctx) => {
    const resolved = resolveDeviceTokenAtom(value, plaintextSchema, expected);
    if (resolved === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `unusable ${expected.domain} atom` });
      return z.NEVER;
    }
    return resolved;
  });
}
