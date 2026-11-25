import { uuidv5 } from '../../common/uuid-v5';
import type { IpxeIdentifierBundle } from '../types/render-request.types';
import { usableIdentifier } from './identifier-bundle';

export { uuidv5 };

export const NIL_UUID = '00000000-0000-0000-0000-000000000000';

// Frozen — regenerating it would change every existing placeholder's identity.
export const PLACEHOLDER_NAMESPACE_UUID = '6f4a1f9e-2c3d-5b7a-9e10-4d2c8f6b3a51';

// Must be stable per bundle (retries resolve to the same placeholder); normalization must match
// deviceLookup()'s canonical form; the hyphen form is frozen, do not swap it for canonicalMac.
export function placeholderIdFromBundle(bundle: IpxeIdentifierBundle): string {
  const canonical = JSON.stringify({
    mac: normalizeMac(usableIdentifier(bundle.mac)),
    ipmi_mac: normalizeMac(usableIdentifier(bundle.ipmi_mac)),
    system_uuid: usableIdentifier(bundle.system_uuid)?.toLowerCase() ?? null,
    serial: usableIdentifier(bundle.serial)?.toLowerCase() ?? null,
    chassis_serial: usableIdentifier(bundle.chassis_serial)?.toLowerCase() ?? null,
    board_serial: usableIdentifier(bundle.board_serial)?.toLowerCase() ?? null,
  });
  return uuidv5(canonical, PLACEHOLDER_NAMESPACE_UUID);
}

function normalizeMac(mac: string | undefined): string | null {
  if (!mac) return null;
  return mac.toLowerCase().replace(/:/g, '-');
}
