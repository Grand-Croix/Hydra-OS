import { ActiveRecordRegistry } from '@repo/active-record';
import type { DiagnosticLogsState } from '@repo/api-client';
import { Prisma } from '@repo/database';

export type { DiagnosticLogsState };

export const DIAGNOSTIC_LOGS_FILTER_VALUES = ['Unreviewed', 'Reviewed', 'Completed'] as const;
export type DiagnosticLogsFilterValue = (typeof DIAGNOSTIC_LOGS_FILTER_VALUES)[number];

export function isDiagnosticLogsFilterValue(value: string): value is DiagnosticLogsFilterValue {
  return (DIAGNOSTIC_LOGS_FILTER_VALUES as readonly string[]).includes(value);
}

const REPORTS_ON_ACTIVE_DEPLOYMENT = Prisma.sql`
  FROM "DeviceDiagnostics" dd
  JOIN "Deployment" dep ON dep."id" = dd."deploymentId" AND dep."endDate" IS NULL
  JOIN "Server" s ON s."id" = dep."serverId"
  JOIN "Device" d ON d."id" = s."deviceId"`;

/** `supplierId` null spans every organisation (admin only); main-app callers must pass their organisation. */
function reportScope(supplierId: string | null): Prisma.Sql {
  return Prisma.sql`d."deletedAt" IS NULL
    AND (${supplierId}::text IS NULL OR d."supplierId" = ${supplierId})
    AND dd."data"->>'source' = 'brokkr-support'
    AND dd."data"->>'verdict_level' IN ('fail', 'warn')`;
}

export async function loadDiagnosticLogStates(
  deviceIds: string[],
  supplierId: string | null,
): Promise<Map<string, DiagnosticLogsState>> {
  if (deviceIds.length === 0) return new Map();
  const rows = await ActiveRecordRegistry.client.$queryRaw<{ deviceId: string; hasFail: boolean; reviewed: boolean }[]>`
    SELECT
      s."deviceId",
      bool_or(dd."data"->>'verdict_level' = 'fail') AS "hasFail",
      bool_and(dd."acknowledgedAt" IS NOT NULL) AS "reviewed"
    ${REPORTS_ON_ACTIVE_DEPLOYMENT}
    WHERE ${reportScope(supplierId)}
      AND s."deviceId" = ANY(${deviceIds}::text[])
      AND dd."completedAt" IS NULL
    GROUP BY s."deviceId"
  `;
  return new Map(rows.map((row) => [row.deviceId, { level: row.hasFail ? 'fail' : 'warn', reviewed: row.reviewed }]));
}

// Unreviewed: an open report nobody viewed. Reviewed: open reports, all viewed. Completed: any completed report.
function stateCondition(states: readonly DiagnosticLogsFilterValue[]): Prisma.Sql {
  return Prisma.sql`(${states.includes('Unreviewed')} AND bool_or(dd."completedAt" IS NULL AND dd."acknowledgedAt" IS NULL))
    OR (${states.includes('Reviewed')}
        AND bool_or(dd."completedAt" IS NULL)
        AND bool_and(dd."completedAt" IS NOT NULL OR dd."acknowledgedAt" IS NOT NULL))
    OR (${states.includes('Completed')} AND bool_or(dd."completedAt" IS NOT NULL))`;
}

export async function loadDeviceIdsByDiagnosticLogsState(
  states: readonly DiagnosticLogsFilterValue[],
  supplierId: string | null,
): Promise<string[]> {
  if (states.length === 0) return [];
  const rows = await ActiveRecordRegistry.client.$queryRaw<{ deviceId: string }[]>`
    SELECT s."deviceId"
    ${REPORTS_ON_ACTIVE_DEPLOYMENT}
    WHERE ${reportScope(supplierId)}
    GROUP BY s."deviceId"
    HAVING ${stateCondition(states)}
  `;
  return rows.map((row) => row.deviceId);
}

export async function countDevicesWithUnreviewedDiagnosticLogs(supplierId: string | null): Promise<number> {
  const [row] = await ActiveRecordRegistry.client.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*) AS "count" FROM (
      SELECT s."deviceId"
      ${REPORTS_ON_ACTIVE_DEPLOYMENT}
      WHERE ${reportScope(supplierId)}
      GROUP BY s."deviceId"
      HAVING ${stateCondition(['Unreviewed'])}
    ) AS "devices"
  `;
  return Number(row?.count ?? 0);
}
