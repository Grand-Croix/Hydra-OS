import { randomBytes, randomInt } from 'node:crypto';

import { generateZoneAclPassword, zoneAclRedisCloudRuleTokens, zoneAclUsername } from '@repo/utils';

import type { DatabaseRef, ResolvedDatabase } from './rediscloud-api-client';

export function generateSpokePassword(): string {
  return generateZoneAclPassword(randomInt);
}

export function generateEncryptionKey(): string {
  return randomBytes(32).toString('base64');
}

export const aclUserName = zoneAclUsername;

export function zoneAclRuleCommands(zoneId: string): string {
  return zoneAclRedisCloudRuleTokens(zoneId).join(' ');
}

/** The zone-controller-facing redis[s]:// URL for a zone's ACL user, built from the resolved
 * database's public endpoint and TLS setting — the same shape brokkr-app's spokeRedisUrl() delivered to Vault. */
export function spokeRedisUrl(
  target: Pick<DatabaseRef, 'databaseId'> & Pick<ResolvedDatabase, 'publicEndpoint' | 'tls'>,
  zoneId: string,
  password: string,
): string {
  if (!target.publicEndpoint) {
    throw new Error(`RedisCloud database ${target.databaseId} reports no public endpoint`);
  }
  const url = new URL(`${target.tls ? 'rediss' : 'redis'}://${target.publicEndpoint}`);
  url.username = aclUserName(zoneId);
  url.password = password;
  return url.toString();
}
