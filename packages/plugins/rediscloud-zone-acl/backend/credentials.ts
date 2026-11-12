import { randomBytes, randomInt } from 'node:crypto';

import { generateZoneAclPassword, zoneAclRuleTokens, zoneAclUsername } from '@repo/utils';

export function generateSpokePassword(): string {
  return generateZoneAclPassword(randomInt);
}

export function generateEncryptionKey(): string {
  return randomBytes(32).toString('base64');
}

export const aclUserName = zoneAclUsername;

export function zoneAclRuleCommands(zoneId: string): string {
  return zoneAclRuleTokens(zoneId).join(' ');
}
