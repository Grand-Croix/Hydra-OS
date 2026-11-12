import { z } from 'zod';

// the bridge's credential routes return plaintext secrets, so telegraf-manager proves itself with this shared token
export const BRIDGE_CREDENTIALS_TOKEN_HEADER = 'x-bridge-credentials-token';

export const bmcCredentialsRequestSchema = z.object({
  device_id: z.string().min(1),
  refresh: z.boolean().default(false),
});

export const bmcCredentialsResponseSchema = z.object({
  bmc_ip: z.string().min(1),
  username: z.string().min(1),
  password: z.string().min(1),
});

export type BmcCredentialsResponse = z.infer<typeof bmcCredentialsResponseSchema>;

export const snmpCredentialsRequestSchema = z.object({
  device_id: z.string().min(1),
});

export const snmpCredentialsResponseSchema = z.object({
  auth_pass: z.string().min(1),
  priv_pass: z.string().min(1).nullable(),
});

export type SnmpCredentialsResponse = z.infer<typeof snmpCredentialsResponseSchema>;

// a bmc that hangs on bad creds never 401s, so both credential caches bound staleness with this ttl
export const BMC_CRED_TTL_MS = 5 * 60 * 1000;
