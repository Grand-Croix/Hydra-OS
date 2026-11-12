import { envDefault } from '@hydrahost/plugin-sdk';
import { z } from 'zod';

export const RedisCloudZoneAclConfigSchema = z
  .object({
    apiKey: z
      .string()
      .min(1)
      .default(envDefault('REDISCLOUD_API_KEY'))
      .describe('RedisCloud account API key used to authenticate management calls.'),
    apiSecret: z
      .string()
      .min(1)
      .default(envDefault('REDISCLOUD_API_SECRET'))
      .describe('RedisCloud account secret key paired with the API key.'),
    apiBaseUrl: z
      .string()
      .url()
      .refine((value) => value.startsWith('https://'), 'apiBaseUrl must use https')
      .default(envDefault('REDISCLOUD_API_BASE_URL', 'https://api.redislabs.com/v1'))
      .describe('Base URL of the RedisCloud REST management API.'),
    subscriptionName: z
      .string()
      .min(1)
      .default(envDefault('REDISCLOUD_SUBSCRIPTION_NAME'))
      .describe('Name of the target RedisCloud subscription under which the ACL user is created.'),
    databaseName: z
      .string()
      .min(1)
      .default(envDefault('REDISCLOUD_DATABASE_NAME'))
      .describe('Name of the target RedisCloud database the ACL rule is scoped to.'),
    kek: z
      .string()
      .regex(/^[0-9a-fA-F]{64}$/, 'KEK must be 64 hex characters (32 bytes)')
      .default(envDefault('REDISCLOUD_ZONE_ACL_KEK'))
      .describe(
        'Hex-encoded 32-byte key-encryption key used to wrap the spoke password and per-zone encryption key at rest.',
      ),
  })
  .describe('RedisCloud zone-ACL plugin settings.');

export type RedisCloudZoneAclConfig = z.infer<typeof RedisCloudZoneAclConfigSchema>;

export const ReconcileResultSchema = z
  .object({
    createdZoneIds: z
      .array(z.string())
      .describe('Zone IDs for which an ACL user, role, and rule were provisioned during this pass.'),
    deactivatedZoneIds: z
      .array(z.string())
      .describe('Zone IDs whose ACL artifacts were torn down during this pass because the zone is no longer active.'),
    errors: z
      .array(z.object({ zoneId: z.string(), message: z.string() }))
      .describe('Per-zone failures encountered during the pass, keyed by zone ID with the error message.'),
  })
  .describe('Outcome of a RedisCloud reconcile pass.');

export type ReconcileResult = z.infer<typeof ReconcileResultSchema>;

export const ZoneAclCredentialSchema = z
  .object({
    zoneId: z.string().describe('Zone UUID the credential belongs to.'),
    userName: z.string().describe('RedisCloud ACL user name the spoke authenticates as.'),
    password: z
      .string()
      .describe('Plaintext ACL password the spoke uses to authenticate; unwrapped from the ledger on read.'),
    encryptionKey: z
      .string()
      .describe(
        'Base64-encoded 32-byte per-zone at-rest encryption key the spoke loads as BRIDGE_AT_REST_KEY; unwrapped from the ledger on read.',
      ),
  })
  .describe('An active spoke ACL credential, surfaced to an instance operator for delivery to the zone.');

export type ZoneAclCredential = z.infer<typeof ZoneAclCredentialSchema>;
