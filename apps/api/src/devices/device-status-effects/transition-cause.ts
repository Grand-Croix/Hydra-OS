import { AsyncLocalStorage } from 'node:async_hooks';

/** The job whose outcome a status write records: a LifecycleJob id, or a legacy Job id (zone controller plan_id). */
export type TransitionCause = { jobId: string; revert?: true };

const causeStorage = new AsyncLocalStorage<TransitionCause>();

/** Runs status writes attributed to the job that caused them. The device-effects Prisma extension stamps the cause onto
 * the queued status transition, so async consumers don't infer it from mutable device state (e.g. device.lastJobId).
 * Pass a cause only for a write that itself sets FAILED, or for a lifecycle revert (marked `revert`), whose
 * notifications are skipped: the extension detects transitions by re-reading the row, so a scoped write that merely
 * observes another writer's concurrent FAILED flip would stamp the wrong job. `null` runs the write with no cause,
 * clearing any outer scope. */
export function withTransitionCause<T>(cause: TransitionCause | null, write: () => PromiseLike<T>): Promise<T> {
  // Await inside the scope: Prisma model calls return lazy PrismaPromises that only run when awaited, so returning one
  // unawaited would execute the query (and the extension's fan-out) outside the cause.
  const run = async () => await write();
  return cause ? causeStorage.run(cause, run) : causeStorage.exit(run);
}

export function currentTransitionCause(): TransitionCause | null {
  return causeStorage.getStore() ?? null;
}
