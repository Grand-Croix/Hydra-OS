import { DeviceSecretKind, DeviceSecretPurpose, ZoneSecretPurpose } from '@repo/database';
import { z } from 'zod';

// Sealed auth-DH ciphertext, never plaintext (the hub writes it; only the zone's zone controller can open it); fields mirror `SealedSecretEnvelope` so the zone controller re-derives byte-identical AAD, and `.strict()` makes contract drift fail closed.
export const DeviceSecretAtomSchema = z
  .object({
    zoneId: z
      .string()
      .uuid()
      .describe('Custody zone the secret was sealed to; bound into the AAD the zone controller re-derives.'),
    zoneKeyId: z
      .string()
      .uuid()
      .describe(
        'ZoneEnrollment.id whose zone_pub sealed the blob; the zone controller selects the matching zone_priv with it.',
      ),
    deviceId: z
      .string()
      .regex(/^(zone-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
      .describe('Device the credential belongs to, or zone-<zoneId> for a zone SNMP default; bound into the AAD.'),
    purpose: z
      .union([z.nativeEnum(DeviceSecretPurpose), z.nativeEnum(ZoneSecretPurpose)])
      .describe('What the credential authenticates to (e.g. BMC, or a zone SNMP default); bound into the AAD.'),
    kind: z
      .nativeEnum(DeviceSecretKind)
      .describe('Decrypted shape of the sealed plaintext (e.g. USER = {user,pass}); bound into the AAD.'),
    keyGen: z
      .number()
      .int()
      .nonnegative()
      .describe('ZoneEnrollment.generation at seal time; a zone re-key supersedes this and invalidates the secret.'),
    ephPub: z.string().base64().describe('Sender ephemeral X25519 public key (base64); the nonce is derived from it.'),
    ciphertext: z
      .string()
      .base64()
      .describe(
        'AEAD ciphertext of the credential plaintext (base64) — the sealed username/password, never cleartext.',
      ),
    tag: z.string().base64().describe('AEAD authentication tag (base64) verifying ciphertext + AAD integrity.'),
  })
  .strict();

export type DeviceSecretAtom = z.infer<typeof DeviceSecretAtomSchema>;
