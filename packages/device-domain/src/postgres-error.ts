import { z } from 'zod';

// The pg driver adapter nests the SQLSTATE under driverAdapterError.cause; top-level `code` is the pre-adapter shape.
const DriverAdapterErrorMeta = z.object({
  driverAdapterError: z.object({
    cause: z.object({ originalCode: z.string(), originalMessage: z.string().default('') }),
  }),
});
const LegacyErrorMeta = z.object({ code: z.string(), message: z.string().default('') });

export interface PostgresError {
  code: string;
  message: string;
}

/** The SQLSTATE and server message behind a raw-query P2010, read from its `meta`. */
export function postgresError(meta: unknown): PostgresError | null {
  const adapter = DriverAdapterErrorMeta.safeParse(meta);
  if (adapter.success) {
    const { originalCode, originalMessage } = adapter.data.driverAdapterError.cause;
    return { code: originalCode, message: originalMessage };
  }
  const legacy = LegacyErrorMeta.safeParse(meta);
  return legacy.success ? { code: legacy.data.code, message: legacy.data.message } : null;
}
