import { timingSafeEqual } from 'node:crypto';

import { BRIDGE_CREDENTIALS_TOKEN_HEADER } from '@repo/monitoring-common';
import type { FastifyRequest } from 'fastify';

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

// the shared token is the boundary, since a proxy location that drops x-forwarded-for looks local; loopback and the
// missing header only add depth, and a bridge with no token configured refuses every caller
export function isCredentialsCaller(
  req: FastifyRequest,
  token: string | undefined = process.env.BRIDGE_CREDENTIALS_TOKEN,
): boolean {
  if (!token) return false;
  if (!LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? '') || req.headers['x-forwarded-for'] !== undefined) {
    return false;
  }
  const presented = req.headers[BRIDGE_CREDENTIALS_TOKEN_HEADER];
  if (typeof presented !== 'string') return false;
  const expected = Buffer.from(token);
  const actual = Buffer.from(presented);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
