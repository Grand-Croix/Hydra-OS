import { type Cable, type CableTerminationType, Prisma, type PrismaClient } from '@repo/database';
import type { PaginatedResult, PaginationQuery } from '@repo/database/pagination';
import { type CableListFilters, listCablePage } from './cable-ends.query';

export type ConnectionKind = 'interface' | 'console' | 'power';

// Near end first. Console and power pair by port kind, not by cable side; patch-panel hops are the cable trace.
const CONNECTION_TERMINATIONS: Record<ConnectionKind, readonly [CableTerminationType, CableTerminationType]> = {
  interface: ['INTERFACE', 'INTERFACE'],
  console: ['CONSOLE_PORT', 'CONSOLE_SERVER_PORT'],
  power: ['POWER_PORT', 'POWER_OUTLET'],
};

function connectionCableIds(kind: ConnectionKind): Prisma.Sql {
  const [near, far] = CONNECTION_TERMINATIONS[kind].map((type) => Prisma.sql`${type}::"CableTerminationType"`);
  return Prisma.sql`
    SELECT ta."cableId" FROM "CableTermination" ta
    JOIN "CableTermination" tb ON tb."cableId" = ta."cableId" AND tb."cableSide" = 'B'
    WHERE ta."cableSide" = 'A'
      AND ((ta."terminationType" = ${near} AND tb."terminationType" = ${far})
        OR (ta."terminationType" = ${far} AND tb."terminationType" = ${near}))
  `;
}

/** One page of cables that directly join the two port kinds of `kind`; `supplierId` null is the admin scope. */
export function listConnectionPage<T>(
  client: Pick<PrismaClient, '$queryRaw'>,
  supplierId: string | null,
  kind: ConnectionKind,
  query: PaginationQuery & CableListFilters,
  toItem: (row: Cable) => T,
): Promise<PaginatedResult<T>> {
  return listCablePage(client, supplierId, query, toItem, connectionCableIds(kind));
}

/** Orders a cable's A and B ends as near (device side) then far; `typeOf` reads an end's port kind. */
export function orientConnection<E>(
  kind: ConnectionKind,
  a: E | null,
  b: E | null,
  typeOf: (end: E) => CableTerminationType,
): { near: E | null; far: E | null } {
  const [near, far] = CONNECTION_TERMINATIONS[kind];
  const swapped = near !== far && ((a !== null && typeOf(a) === far) || (b !== null && typeOf(b) === near));
  return swapped ? { near: b, far: a } : { near: a, far: b };
}
