import { timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

// the zone controller's credential routes return plaintext secrets, so telegraf-manager proves itself with this
// shared token
export const ZCTRL_CREDENTIALS_TOKEN_HEADER = 'x-bridge-credentials-token';

/** @deprecated Use `ZCTRL_CREDENTIALS_TOKEN_HEADER`. The value stays `'x-bridge-credentials-token'`: it is an HTTP header. */
export const BRIDGE_CREDENTIALS_TOKEN_HEADER = ZCTRL_CREDENTIALS_TOKEN_HEADER;

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * Whether a request may read plaintext credentials: the zone controller's credential routes and
 * telegraf-manager's secrets route share this gate. The token is the boundary, since the zone controller job
 * shares the host's network and a proxy location that drops x-forwarded-for looks local; loopback and the
 * missing header only add depth, and with no token configured every caller is refused.
 */
export function isCredentialsCaller(
  req: { socket: { remoteAddress?: string }; headers: Record<string, string | string[] | undefined> },
  token: string | undefined,
): boolean {
  if (!token) return false;
  if (!LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? '') || req.headers['x-forwarded-for'] !== undefined) {
    return false;
  }
  const presented = req.headers[ZCTRL_CREDENTIALS_TOKEN_HEADER];
  if (typeof presented !== 'string') return false;
  const expected = Buffer.from(token);
  const actual = Buffer.from(presented);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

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
