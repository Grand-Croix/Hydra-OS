import type { Logger } from '@nestjs/common';

type WithClusterLock = (lockKey: string, fn: () => Promise<void>) => Promise<void>;

interface QueuedChange<T> {
  change: T;
  apply: (changes: T[]) => Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
}

/** Applies every membership change queued for one Netris server cluster in a single write under the cluster lock. */
export class NetrisClusterBatcher<T> {
  private readonly queues = new Map<string, QueuedChange<T>[]>();

  constructor(
    private readonly withClusterLock: WithClusterLock,
    private readonly logger: Pick<Logger, 'warn'>,
  ) {}

  /** Resolves once the write that carried this change has been applied. */
  submit(lockKey: string, change: T, apply: (changes: T[]) => Promise<void>): Promise<void> {
    return new Promise((resolve, reject) => {
      const queued = { change, apply, resolve, reject };
      const queue = this.queues.get(lockKey);
      if (queue) {
        queue.push(queued);
        return;
      }
      this.queues.set(lockKey, [queued]);
      void this.drain(lockKey);
    });
  }

  private async drain(lockKey: string): Promise<void> {
    for (;;) {
      const queue = this.queues.get(lockKey);
      if (!queue || queue.length === 0) {
        this.queues.delete(lockKey);
        return;
      }
      await this.applyBatch(lockKey, queue.splice(0));
    }
  }

  private async applyBatch(lockKey: string, batch: QueuedChange<T>[]): Promise<void> {
    const [first] = batch;
    if (!first) return;
    try {
      await this.withClusterLock(lockKey, () => first.apply(batch.map((queued) => queued.change)));
      batch.forEach((queued) => queued.resolve());
    } catch (error) {
      if (batch.length === 1) {
        first.reject(error);
        return;
      }
      this.logger.warn(
        `Netris cluster write for ${batch.length} changes failed; applying each on its own: ${errorMessage(error)}`,
      );
      for (const queued of batch) {
        try {
          await this.withClusterLock(lockKey, () => queued.apply([queued.change]));
          queued.resolve();
        } catch (singleError) {
          queued.reject(singleError);
        }
      }
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
