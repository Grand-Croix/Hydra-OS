import { randomBytes, randomInt } from 'node:crypto';

import {
  generateZoneAclPassword,
  ZONE_ACL_USERNAME_PREFIX,
  zoneAclRuleTokens,
  zoneAclUsername,
  zoneIdFromAclUsername,
} from '@repo/utils';

export const SPOKE_USER_PREFIX = ZONE_ACL_USERNAME_PREFIX;

export function generateSpokePassword(): string {
  return generateZoneAclPassword(randomInt);
}

export function generateEncryptionKey(): string {
  return randomBytes(32).toString('base64');
}

export const aclUserName = zoneAclUsername;

export const zoneIdFromUserName = zoneIdFromAclUsername;

export function zoneAclRuleCommands(zoneId: string): string {
  return zoneAclRuleTokens(zoneId).join(' ');
}
