import { z } from 'zod';
import type { AuthApi } from './auth.js';
import { sql } from './ipam.js';
import { page, parseResponse } from './organizations.js';

const EventBody = z.object({
  actionKey: z.string(),
  durability: z.string(),
  outcome: z.string(),
  targetId: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
});
export type LoggedEvent = z.infer<typeof EventBody>;

const ChangelogRow = z.object({ tableName: z.string(), pk: z.string(), deleted: z.boolean() });

export function forced(path: string): string {
  return `${path}?force=true`;
}

const IpamChangelogEntry = z.object({ action: z.string() });

export async function ipamChangelogActions(api: AuthApi, tableName: string, pk: string): Promise<string[]> {
  const response = await api.request('GET', `/api/v1/ipam/changelog?tableName=${tableName}&pk=${pk}`);
  return parseResponse(response, 200, page(IpamChangelogEntry), `reading the ${tableName} changelog`).data.map(
    (entry) => entry.action,
  );
}

/** Refused and denied attempts on the record are logged too; only the delete that went through is returned. */
export async function succeededDeletes(api: AuthApi, targetId: string): Promise<LoggedEvent[]> {
  const response = await api.request('GET', `/api/v1/event-log?targetId=${targetId}&pageSize=100`);
  const events = parseResponse(response, 200, page(EventBody), `reading the event log for ${targetId}`).data;
  return events.filter((event) => event.actionKey.endsWith('.delete') && event.outcome === 'SUCCEEDED');
}

/** Read from the table: DCIM changelog rows have no read API. `deleted` is a hard delete or a newly set `deletedAt`. */
export async function changelogOf(pks: string[]): Promise<Array<z.infer<typeof ChangelogRow>>> {
  return sql(async (client) => {
    const { rows } = await client.query(
      `SELECT "tableName", pk::text AS pk,
              (after = 'null'::jsonb OR (before->>'deletedAt' IS NULL AND after->>'deletedAt' IS NOT NULL)) AS deleted
       FROM "Changelog" WHERE pk = ANY($1::uuid[]) ORDER BY "createdAt"`,
      [pks],
    );
    return z.array(ChangelogRow).parse(rows);
  });
}
