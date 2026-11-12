import { type CableTerminationType, isSerializationConflict, Prisma } from '@repo/database';
import { sleep } from '@repo/utils';
import { hasCableEnd } from './cable-ends.query';

const SERIALIZATION_RETRIES = 3;
const RETRY_BACKOFF_MS = 50;

export interface TransactionRunner {
  $transaction<R>(
    run: (tx: Prisma.TransactionClient) => Promise<R>,
    options: { isolationLevel: Prisma.TransactionIsolationLevel },
  ): Promise<R>;
}

export interface CableEndRefusals {
  cabled: () => Error;
  raced: () => Error;
}

/** Retries a serialization failure with backoff; one outlasting the retries throws `raced`. */
export async function runSerializable<T>(
  client: TransactionRunner,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
  raced: () => Error,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await client.$transaction(run, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (!isSerializationConflict(error)) throw error;
      if (attempt > SERIALIZATION_RETRIES) throw raced();
      await sleep(RETRY_BACKOFF_MS * 2 ** (attempt - 1));
    }
  }
}

// No foreign key covers a polymorphic cable end, so the check and delete share a serializable transaction; a
// serialization failure is retried so a cable that raced in meets the check, and one outlasting the retries is `raced`.
export function deleteWithoutCableEnds<T>(
  client: TransactionRunner,
  terminationType: CableTerminationType,
  ids: string[],
  deletePorts: (tx: Prisma.TransactionClient) => Promise<T>,
  refusals: CableEndRefusals,
): Promise<T> {
  return runSerializable(
    client,
    async (tx) => {
      if (await hasCableEnd(tx, terminationType, ids)) throw refusals.cabled();
      return deletePorts(tx);
    },
    refusals.raced,
  );
}
