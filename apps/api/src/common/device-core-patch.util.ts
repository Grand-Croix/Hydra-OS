import { sanitizeNickname } from './sanitize-nickname.util';

type DeviceCorePatch = { nickname?: string | null; description?: string | null };

export function buildDeviceCorePatch(input: DeviceCorePatch): DeviceCorePatch {
  const patch: DeviceCorePatch = {};
  if (input.description !== undefined) patch.description = input.description;
  if (input.nickname !== undefined) {
    patch.nickname = input.nickname === null ? null : sanitizeNickname(input.nickname).trim() || null;
  }
  return patch;
}
