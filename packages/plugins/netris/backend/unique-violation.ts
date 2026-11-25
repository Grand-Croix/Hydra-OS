import { Prisma } from '@repo/database';
import { z } from 'zod';

const DriverAdapterUniqueViolationSchema = z.object({
  driverAdapterError: z.object({
    cause: z.object({ originalCode: z.literal('23505'), originalMessage: z.string() }),
  }),
});

// The pg driver adapter sets no meta.target or error.cause on a unique violation (P2002 or P2010):
// the Postgres code and the message naming the constraint live only in meta.driverAdapterError.cause.
export function driverAdapterUniqueViolationMessage(error: unknown): string | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  const parsed = DriverAdapterUniqueViolationSchema.safeParse(error.meta);
  return parsed.success ? parsed.data.driverAdapterError.cause.originalMessage : null;
}
