import type { Client } from '@connectrpc/connect';
import { ConnectError } from '@connectrpc/connect';
import {
  Backoff,
  DEFAULT_RPC_DEADLINE_MS,
  makeLogger,
  sleepWithAbort,
  type TransportPool,
} from '@repo/agent-channel-client';
import type { AgentService } from '@repo/agent-channel-client/gen/brokkr/agent/v1/agent_pb';
import type { PartialResult, WorkProgress, WorkResponse } from '@repo/agent-channel-client/gen/brokkr/agent/v1/work_pb';
import { getErrorMessage } from '@repo/utils';
import { REPORTER_NON_RETRYABLE_CODES, RETRYABLE_GRPC_CODES } from './retryable-codes';

const logger = makeLogger('result-reporter');

type AgentServiceClient = Client<typeof AgentService>;

export interface ReportOptions {
  // Option key filled by callers in this package; it is a callback argument, never serialized.
  preferredZctrl?: string;
  retryInitialMs?: number;
  retryMaxMs?: number;
  /** Abandons the report once aborted: cancels the in-flight attempt and every pending retry. */
  signal?: AbortSignal;
}

export interface ResultReporter {
  reportResult(response: WorkResponse, opts?: ReportOptions): Promise<void>;
  reportProgress(progress: WorkProgress, opts?: ReportOptions): Promise<void>;
  reportPartialResult(partial: PartialResult, opts?: ReportOptions): Promise<void>;
}

export interface ResultReporterOptions {
  /** Per-call deadline (ms); a dead link fails within it instead of hanging on TCP retransmits. */
  deadlineMs?: number;
}

export { DEFAULT_RPC_DEADLINE_MS } from '@repo/agent-channel-client';
const MAX_RETRIES_PER_ZCTRL = 8;
const RETRY_INITIAL_MS = 200;
const RETRY_MAX_MS = 5000;

function isRetryable(err: unknown): boolean {
  const msg = getErrorMessage(err);
  if (/NGHTTP2_REFUSED_STREAM|REFUSED_STREAM|ECONNREFUSED|ECONNRESET|ENOTFOUND/i.test(msg)) {
    return true;
  }
  if (err instanceof ConnectError) {
    return RETRYABLE_GRPC_CODES.has(err.code) && !REPORTER_NON_RETRYABLE_CODES.has(err.code);
  }
  return /UNAVAILABLE/i.test(msg);
}

async function attemptWithRetry(
  fn: () => Promise<void>,
  onRetry: (err: unknown, delayMs: number, attempt: number) => void,
  backoffCfg: { initial_ms: number; max_ms: number } = { initial_ms: RETRY_INITIAL_MS, max_ms: RETRY_MAX_MS },
  signal?: AbortSignal,
): Promise<void> {
  const backoff = new Backoff(backoffCfg);
  let attempt = 0;
  while (true) {
    signal?.throwIfAborted();
    try {
      await fn();
      return;
    } catch (error) {
      if (signal?.aborted || attempt >= MAX_RETRIES_PER_ZCTRL || !isRetryable(error)) {
        throw error;
      }
      attempt += 1;
      const delayMs = backoff.next();
      onRetry(error, delayMs, attempt);
      await sleepWithAbort(delayMs, signal);
    }
  }
}

async function tryWithFallback(
  pool: TransportPool,
  rpcName: string,
  opts: ReportOptions,
  fn: (client: AgentServiceClient) => Promise<void>,
): Promise<void> {
  const preferredAddress = opts.preferredZctrl;
  const backoffCfg = {
    initial_ms: opts.retryInitialMs ?? RETRY_INITIAL_MS,
    max_ms: opts.retryMaxMs ?? RETRY_MAX_MS,
  };
  const addresses = pool.listAddresses();

  const ordered: string[] = [];
  if (preferredAddress && addresses.includes(preferredAddress)) {
    ordered.push(preferredAddress);
  }
  for (const addr of addresses) {
    if (addr !== preferredAddress) {
      ordered.push(addr);
    }
  }

  if (ordered.length === 0) {
    throw new Error(`${rpcName}: no zone controllers available in pool`);
  }

  let lastError: unknown;
  for (const addr of ordered) {
    try {
      await attemptWithRetry(
        async () => {
          const client = pool.getClient(addr);
          await fn(client);
        },
        (err, delayMs, attempt) => {
          logger.warn(`${rpcName} retrying after transient error`, {
            address: addr,
            attempt,
            delay_ms: delayMs,
            err: getErrorMessage(err),
          });
        },
        backoffCfg,
        opts.signal,
      );
      return;
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      lastError = error;
      logger.warn(`${rpcName} failed on zone controller, trying next`, {
        address: addr,
        err: getErrorMessage(error),
      });
    }
  }

  // Failover is safe: results are idempotent by work_id (Redis SET overwrites, duplicate PUBLISH is a no-op).
  throw new Error(
    `${rpcName}: all ${ordered.length} zone controllers failed; last error: ${getErrorMessage(lastError)}`,
  );
}

export function createResultReporter(pool: TransportPool, options: ResultReporterOptions = {}): ResultReporter {
  const timeoutMs = options.deadlineMs ?? DEFAULT_RPC_DEADLINE_MS;
  const callOptions = (opts: ReportOptions) =>
    opts.signal === undefined ? { timeoutMs } : { timeoutMs, signal: opts.signal };
  return {
    async reportResult(response: WorkResponse, opts: ReportOptions = {}): Promise<void> {
      await tryWithFallback(pool, 'reportResult', opts, async (client) => {
        await client.reportResult(response, callOptions(opts));
      });
    },

    async reportProgress(progress: WorkProgress, opts: ReportOptions = {}): Promise<void> {
      try {
        await tryWithFallback(pool, 'reportProgress', opts, async (client) => {
          await client.reportProgress(progress, callOptions(opts));
        });
      } catch (error) {
        if (opts.signal?.aborted) {
          logger.debug('reportProgress abandoned', { work_id: progress.workId });
          return;
        }
        logger.warn('reportProgress: all zone controllers failed, dropping progress', {
          work_id: progress.workId,
          err: getErrorMessage(error),
        });
      }
    },

    async reportPartialResult(partial: PartialResult, opts: ReportOptions = {}): Promise<void> {
      await tryWithFallback(pool, 'reportPartialResult', opts, async (client) => {
        await client.reportPartialResult(partial, callOptions(opts));
      });
    },
  };
}
