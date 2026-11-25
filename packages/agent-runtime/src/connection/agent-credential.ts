import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

import { create } from '@bufbuild/protobuf';
import { Code, ConnectError } from '@connectrpc/connect';
import { z } from 'zod';

import {
  makeLogger,
  sleepWithAbort,
  type AgentCredential,
  type Backoff,
  type TransportPool,
} from '@repo/agent-channel-client';
import { RenewTokenRequestSchema, type RenewTokenAck } from '@repo/agent-channel-client/gen/brokkr/agent/v1/agent_pb';
import { getErrorMessage } from '@repo/utils';
import { readFileIfPresent, writeFileAtomic } from '../fs-utils';
import { RETRYABLE_GRPC_CODES } from './retryable-codes';
const logger = makeLogger('agent-credential');

const CREDENTIAL_FILE_MODE = 0o600;
const EXCHANGE_TIMEOUT_MS = 30_000;
// ConnectError.from maps non-gRPC errors to Unknown; retry it and Canceled so only a clear refusal is fatal.
const TRANSIENT_CODES: ReadonlySet<Code> = new Set([...RETRYABLE_GRPC_CODES, Code.Unknown, Code.Canceled]);

const PersistedCredential = z.object({
  token: z.string().min(1),
  expires_in_s: z.number().int().nonnegative(),
});

const BootstrapToken = z.string().trim().min(1, 'bootstrap token file is empty');

export class BootstrapExchangeError extends Error {
  override readonly name = 'BootstrapExchangeError';
}

export async function readPersistedCredential(path: string): Promise<AgentCredential | null> {
  const raw = await readFileIfPresent(path);
  if (raw === undefined) return null;
  const parsed = PersistedCredential.parse(JSON.parse(raw));
  return { token: parsed.token, expiresInS: parsed.expires_in_s };
}

export async function persistCredential(path: string, credential: AgentCredential): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const body = PersistedCredential.parse({ token: credential.token, expires_in_s: credential.expiresInS });
  await writeFileAtomic(path, JSON.stringify(body), CREDENTIAL_FILE_MODE);
}

export async function readBootstrapToken(path: string): Promise<string> {
  const raw = await readFileIfPresent(path);
  if (raw === undefined) throw new BootstrapExchangeError(`bootstrap token file not found: ${path}`);
  const parsed = BootstrapToken.safeParse(raw);
  if (!parsed.success) throw new BootstrapExchangeError(`bootstrap token file is empty: ${path}`);
  return parsed.data;
}

export interface BootstrapExchangeOptions {
  pool: TransportPool;
  addresses: readonly string[];
  backoff: Backoff;
  signal: AbortSignal;
}

// Retries only transient failures; any other rejection means the token is unusable, so the caller must stop.
export async function exchangeBootstrapToken(opts: BootstrapExchangeOptions): Promise<AgentCredential | null> {
  const request = create(RenewTokenRequestSchema, {});
  while (!opts.signal.aborted) {
    for (const address of opts.addresses) {
      if (opts.signal.aborted) return null;
      let ack: RenewTokenAck;
      try {
        ack = await opts.pool
          .getClient(address)
          .renewToken(request, { signal: opts.signal, timeoutMs: EXCHANGE_TIMEOUT_MS });
      } catch (err) {
        const code = ConnectError.from(err).code;
        if (!TRANSIENT_CODES.has(code)) {
          throw new BootstrapExchangeError(`zone controller ${address} rejected the bootstrap token: ${Code[code]}`);
        }
        logger.warn('bootstrap exchange failed on zone controller, trying next', {
          address,
          code: Code[code],
          err: getErrorMessage(err),
        });
        continue;
      }
      if (ack.credential === undefined || ack.credential.token === '') {
        throw new BootstrapExchangeError(`zone controller ${address} returned no credential for the bootstrap token`);
      }
      return { token: ack.credential.token, expiresInS: ack.credential.expiresInS };
    }
    const delayMs = opts.backoff.next();
    logger.warn('bootstrap exchange failed on every zone controller, retrying', {
      attempted: opts.addresses.length,
      delay_ms: delayMs,
    });
    await sleepWithAbort(delayMs, opts.signal);
  }
  return null;
}
