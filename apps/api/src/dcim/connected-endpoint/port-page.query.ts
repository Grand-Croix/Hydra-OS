import { BadRequestException } from '@nestjs/common';
import {
  ActiveRecordRegistry,
  rawConditions,
  rawOrderBy,
  rawPageBounds,
  rawTable,
  type RawIdPage,
} from '@repo/active-record';
import { CableTerminationType, Prisma, TagObjectType, type PrismaClient } from '@repo/database';
import type { PaginatedResult, PaginationConfig, PaginationQuery } from '@repo/database/pagination';
import { buildPaginatedResponse } from '@repo/database/pagination';
import { taggedObjectIds } from '@repo/tags';

export interface PortListFilters {
  rackId?: string;
  cabled?: boolean;
  connected?: boolean;
  occupied?: boolean;
  tagId?: string[];
}

export type PortListQuery = PaginationQuery & PortListFilters;

/** One port kind's table and the enum values that key its cables and tags. */
export interface PortTable {
  table: string;
  terminationType: CableTerminationType;
  tagObjectType: TagObjectType;
  /** Interfaces soft-delete and can be marked connected without a cable; other port kinds do neither. */
  softDeleted?: boolean;
  markConnected?: boolean;
  /** Sorts ahead of natural name when the caller picks no sort. */
  defaultLeadingSort?: Prisma.Sql[];
}

export const CONSOLE_PORT_TABLE: PortTable = {
  table: 'ConsolePort',
  terminationType: CableTerminationType.CONSOLE_PORT,
  tagObjectType: TagObjectType.CONSOLE_PORT,
};

export const CONSOLE_SERVER_PORT_TABLE: PortTable = {
  table: 'ConsoleServerPort',
  terminationType: CableTerminationType.CONSOLE_SERVER_PORT,
  tagObjectType: TagObjectType.CONSOLE_SERVER_PORT,
};

export const POWER_PORT_TABLE: PortTable = {
  table: 'PowerPort',
  terminationType: CableTerminationType.POWER_PORT,
  tagObjectType: TagObjectType.POWER_PORT,
};

export const POWER_OUTLET_TABLE: PortTable = {
  table: 'PowerOutlet',
  terminationType: CableTerminationType.POWER_OUTLET,
  tagObjectType: TagObjectType.POWER_OUTLET,
};

export const FRONT_PORT_TABLE: PortTable = {
  table: 'FrontPort',
  terminationType: CableTerminationType.FRONT_PORT,
  tagObjectType: TagObjectType.FRONT_PORT,
};

export const REAR_PORT_TABLE: PortTable = {
  table: 'RearPort',
  terminationType: CableTerminationType.REAR_PORT,
  tagObjectType: TagObjectType.REAR_PORT,
};

function holds(wanted: boolean, predicate: Prisma.Sql): Prisma.Sql {
  return wanted ? predicate : Prisma.sql`NOT ${predicate}`;
}

const FAR_END = Prisma.sql` AND EXISTS (
  SELECT 1 FROM "CableTermination" far WHERE far."cableId" = ct."cableId" AND far."id" <> ct."id"
)`;

// Correlated so each port probes the (terminationType, terminationId) unique index, not every tenant's cables.
function cabled(type: CableTerminationType, farEnd = Prisma.empty): Prisma.Sql {
  return Prisma.sql`EXISTS (
    SELECT 1 FROM "CableTermination" ct
    WHERE ct."terminationType" = ${type}::"CableTerminationType" AND ct."terminationId" = p."id"${farEnd}
  )`;
}

function filterConditions(port: PortTable, filters: PortListFilters): Prisma.Sql[] {
  const conditions: Prisma.Sql[] = [];
  if (filters.rackId) {
    conditions.push(
      Prisma.sql`EXISTS (SELECT 1 FROM "DeviceRackAssignment" ra WHERE ra."deviceId" = d."id" AND ra."rackId" = ${filters.rackId})`,
    );
  }
  if (filters.cabled !== undefined) conditions.push(holds(filters.cabled, cabled(port.terminationType)));
  if (filters.connected !== undefined) {
    conditions.push(holds(filters.connected, cabled(port.terminationType, FAR_END)));
  }
  if (filters.occupied !== undefined) {
    const occupied = port.markConnected
      ? Prisma.sql`(${cabled(port.terminationType)} OR p."markConnected")`
      : cabled(port.terminationType);
    conditions.push(holds(filters.occupied, occupied));
  }
  if (filters.tagId?.length) {
    conditions.push(Prisma.sql`p."id" IN (${taggedObjectIds(port.tagObjectType, filters.tagId)})`);
  }
  return conditions;
}

// Raw SQL: cable and tag membership are subqueries over polymorphic termination ids that Prisma cannot join to a
// port, and a popular tag is past the IN-list bind-parameter limit. Pins mirror the records' device.supplierId policy.
export async function listPortPage(
  client: Pick<PrismaClient, '$queryRaw'>,
  port: PortTable,
  supplierId: string,
  query: PortListQuery,
  config: PaginationConfig,
  kindConditions: Prisma.Sql[] = [],
): Promise<RawIdPage> {
  const conditions = [
    Prisma.sql`d."supplierId" = ${supplierId}`,
    ...(port.softDeleted ? [Prisma.sql`p."deletedAt" IS NULL`] : []),
    ...rawConditions('p', query, config, { device: 'd' }),
    ...filterConditions(port, query),
    ...kindConditions,
  ];
  const from = Prisma.sql`FROM ${rawTable(port.table)} p JOIN "Device" d ON d."id" = p."deviceId" WHERE ${Prisma.join(conditions, ' AND ')}`;

  const [rows, counts] = await Promise.all([
    client.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT p."id" ${from} ${rawOrderBy('p', query, config, port.defaultLeadingSort)} ${rawPageBounds(query, config)}`,
    ),
    client.$queryRaw<Array<{ count: number }>>(Prisma.sql`SELECT count(*)::int AS "count" ${from}`),
  ]);

  return { ids: rows.map((row) => row.id), totalItems: counts[0]?.count ?? 0 };
}

/** Pages one port kind through the raw query, then re-reads that page through the record's scoped finder, in order. */
export async function listPortRecords<R extends { data: { id?: string } }>(
  port: PortTable,
  query: PortListQuery,
  config: PaginationConfig,
  hydrate: (ids: string[]) => Promise<R[]>,
  kindConditions?: Prisma.Sql[],
): Promise<PaginatedResult<R>> {
  const ctx = ActiveRecordRegistry.context;
  if (!ctx) {
    throw new BadRequestException('No active organization in request context');
  }
  const { ids, totalItems } = await listPortPage(
    ActiveRecordRegistry.client,
    port,
    ctx.organizationId,
    query,
    config,
    kindConditions,
  );
  const byId = new Map((await hydrate(ids)).map((record) => [record.data.id, record]));
  const ordered = ids.flatMap((id) => byId.get(id) ?? []);
  return buildPaginatedResponse(ordered, totalItems, query, config.defaultPageSize);
}
