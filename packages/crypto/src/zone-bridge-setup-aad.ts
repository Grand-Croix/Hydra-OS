import { Buffer } from 'node:buffer';

import { isNonEmptyString, serializeAadFlat } from './aad-internal';

export const ZONE_BRIDGE_SETUP_AAD_VERSION = 1;

/** The four encrypted columns of the ZoneBridgeSetup row. The union (not a free string) makes
 * a typo'd column name a compile error instead of a permanently undecryptable envelope. */
export type ZoneBridgeSetupColumn =
  | 'secretIdEncrypted'
  | 'userPasswordEncrypted'
  | 'ipmiPasswordEncrypted'
  | 'sshPrivateKeyEncrypted';

export interface ZoneBridgeSetupAadFields {
  zoneId: string;
  column: ZoneBridgeSetupColumn;
}

/** Binds a ZoneBridgeSetup envelope to its row and column (same canonical form as
 * deviceSecretAad): copying ciphertext to another zone's row or another column fails closed. */
export function zoneBridgeSetupAad(fields: ZoneBridgeSetupAadFields): Buffer {
  for (const key of ['zoneId', 'column'] as const) {
    if (!isNonEmptyString(fields[key])) {
      throw new Error(`zoneBridgeSetupAad.${key} must be a non-empty string`);
    }
  }
  return serializeAadFlat({
    aad_v: ZONE_BRIDGE_SETUP_AAD_VERSION,
    column: fields.column,
    purpose: 'zone-bridge-setup',
    zone_id: fields.zoneId,
  });
}
