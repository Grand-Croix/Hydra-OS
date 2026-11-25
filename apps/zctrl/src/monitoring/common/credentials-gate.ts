import { isCredentialsCaller as holdsCredentialsToken } from '@repo/monitoring-common';
import type { FastifyRequest } from 'fastify';

// the shared gate with this zone controller's own token
export function isCredentialsCaller(
  req: FastifyRequest,
  token: string | undefined = process.env.BRIDGE_CREDENTIALS_TOKEN,
): boolean {
  return holdsCredentialsToken(req, token);
}
