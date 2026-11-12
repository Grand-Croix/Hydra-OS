import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { makeLogger } from '@repo/agent-channel-client';
import { WorkResponse } from '@repo/bridge-agent-protocol';
import { getErrorMessage } from '@repo/utils';
import { writeFileAtomic } from '../fs-utils';

const logger = makeLogger('result-outbox');

// Terminal results whose delivery failed (link down after a network apply, agent
// restart mid-operation) are parked here and replayed on the next accepted session.

export interface ResultOutbox {
  enqueue(response: WorkResponse): Promise<void>;
  /** Delivers every parked result; a failed delivery stays parked for the next flush. */
  flush(deliver: (response: WorkResponse) => Promise<void>): Promise<number>;
  list(): Promise<WorkResponse[]>;
}

export interface ResultOutboxOptions {
  /** Entries older than this are dropped unsent; the hub has long since given up on them. */
  maxAgeMs?: number;
  now?: () => number;
}

const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface OutboxEntry {
  enqueued_at: number;
  response: WorkResponse;
}

function entryFileName(workId: string): string {
  return `${Buffer.from(workId).toString('base64url')}.json`;
}

export function createResultOutbox(dir: string, options: ResultOutboxOptions = {}): ResultOutbox {
  const maxAgeMs = options.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
  const now = options.now ?? Date.now;
  let flushing: Promise<number> | null = null;

  async function readEntries(): Promise<Array<{ path: string; entry: OutboxEntry }>> {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    const entries: Array<{ path: string; entry: OutboxEntry }> = [];
    for (const name of names.filter((n) => n.endsWith('.json')).sort()) {
      const path = join(dir, name);
      try {
        const raw = JSON.parse(await readFile(path, 'utf8')) as Partial<OutboxEntry>;
        const response = WorkResponse.parse(raw.response);
        const enqueuedAt = typeof raw.enqueued_at === 'number' ? raw.enqueued_at : 0;
        if (now() - enqueuedAt > maxAgeMs) {
          logger.warn('dropping expired outbox result', { work_id: response.work_id, path });
          await rm(path, { force: true });
          continue;
        }
        entries.push({ path, entry: { enqueued_at: enqueuedAt, response } });
      } catch (error) {
        logger.warn('dropping unreadable outbox entry', { path, err: getErrorMessage(error) });
        await rm(path, { force: true });
      }
    }
    return entries.sort((a, b) => a.entry.enqueued_at - b.entry.enqueued_at);
  }

  return {
    async enqueue(response) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const entry: OutboxEntry = { enqueued_at: now(), response };
      await writeFileAtomic(join(dir, entryFileName(response.work_id)), `${JSON.stringify(entry)}\n`, 0o600);
      logger.warn('result parked in outbox for delivery on the next session', { work_id: response.work_id });
    },

    flush(deliver) {
      // One flush at a time: concurrent session accepts must not double-deliver.
      if (flushing !== null) return flushing;
      flushing = (async () => {
        let delivered = 0;
        for (const { path, entry } of await readEntries()) {
          try {
            await deliver(entry.response);
            await rm(path, { force: true });
            delivered += 1;
            logger.info('outbox result delivered', { work_id: entry.response.work_id });
          } catch (error) {
            logger.warn('outbox result delivery failed; keeping it parked', {
              work_id: entry.response.work_id,
              err: getErrorMessage(error),
            });
          }
        }
        return delivered;
      })().finally(() => {
        flushing = null;
      });
      return flushing;
    },

    async list() {
      return (await readEntries()).map(({ entry }) => entry.response);
    },
  };
}
