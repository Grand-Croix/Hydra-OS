import { Prisma, type PrismaClient } from '@repo/database';
import { postgresError } from './postgres-error';

// A refused cast aborts the transaction it runs in; a transaction client has no `$transaction`, so it can't be passed.
type CidrCastClient = Pick<PrismaClient, '$queryRaw' | '$transaction'>;

/**
 * Postgres's canonical text for a CIDR (host bits cleared), or null when Postgres refuses it.
 * `::cidr` first because only it takes classful shorthand (172.20.5); it refuses host bits, so retry through `::inet`.
 */
export async function normalizeCidrText(client: CidrCastClient, input: string): Promise<string | null> {
  return (
    (await castToText(client, Prisma.sql`${input}::cidr`)) ??
    (await castToText(client, Prisma.sql`${input}::inet::cidr`))
  );
}

async function castToText(client: CidrCastClient, cast: Prisma.Sql): Promise<string | null> {
  try {
    const rows = await client.$queryRaw<Array<{ normalized: string | null }>>`SELECT (${cast})::text AS normalized`;
    return rows[0]?.normalized ?? null;
  } catch (error) {
    if (isRefusedCast(error)) return null;
    throw error;
  }
}

// Only a refused cast (invalid_text_representation) means bad input; anything else is an infra failure.
function isRefusedCast(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && postgresError(error.meta)?.code === '22P02';
}
