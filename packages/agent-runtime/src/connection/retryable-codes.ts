import { Code } from '@connectrpc/connect';

export const RETRYABLE_GRPC_CODES: ReadonlySet<Code> = new Set([
  Code.Unavailable,
  Code.Internal,
  Code.ResourceExhausted,
  Code.Aborted,
  Code.DeadlineExceeded,
]);

// DeadlineExceeded is retryable in general (e.g. bootstrap token exchange) but not for
// result/progress reporting: a spent deadline means the zone-controller link is dead; fall through to the next.
export const REPORTER_NON_RETRYABLE_CODES: ReadonlySet<Code> = new Set([Code.DeadlineExceeded]);
