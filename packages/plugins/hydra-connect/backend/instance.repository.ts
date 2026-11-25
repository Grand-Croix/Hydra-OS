import { PLUGIN_SCHEMA_DB, type PluginSchemaDb } from '@hydrahost/plugin-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

export const InstanceRowSchema = z.object({
  instanceId: z.string(),
  apiKey: z.string(),
  registeredAt: z.date(),
  updateNoticeAt: z.date().nullable(),
  updateNoticeUrl: z.string().nullable(),
  updateNoticeVersion: z.string().nullable(),
  lastHeartbeatAt: z.date().nullable(),
  lastEventSentAt: z.date().nullable(),
});
export type InstanceRow = z.infer<typeof InstanceRowSchema>;

const InstanceRowsSchema = z.array(InstanceRowSchema);

export interface UpdateNotice {
  version: string;
  url: string;
  at: Date;
}

/** The singleton registration row (id = 1) in the plugin's own schema. */
@Injectable()
export class InstanceRepository {
  constructor(@Inject(PLUGIN_SCHEMA_DB) private readonly db: PluginSchemaDb) {}

  async find(): Promise<InstanceRow | null> {
    const rows = await this.db.$queryRaw<unknown>`
      SELECT instance_id AS "instanceId", api_key AS "apiKey", registered_at AS "registeredAt",
        update_notice_at AS "updateNoticeAt", update_notice_url AS "updateNoticeUrl",
        update_notice_version AS "updateNoticeVersion", last_heartbeat_at AS "lastHeartbeatAt",
        last_event_sent_at AS "lastEventSentAt"
      FROM instance WHERE id = 1`;
    return InstanceRowsSchema.parse(rows)[0] ?? null;
  }

  /** Null when a row already exists: another replica registered first. */
  async insert(instanceId: string, apiKey: string): Promise<InstanceRow | null> {
    const rows = await this.db.$queryRaw<unknown>`
      INSERT INTO instance (id, instance_id, api_key) VALUES (1, ${instanceId}, ${apiKey})
      ON CONFLICT (id) DO NOTHING
      RETURNING instance_id AS "instanceId", api_key AS "apiKey", registered_at AS "registeredAt",
        update_notice_at AS "updateNoticeAt", update_notice_url AS "updateNoticeUrl",
        update_notice_version AS "updateNoticeVersion", last_heartbeat_at AS "lastHeartbeatAt",
        last_event_sent_at AS "lastEventSentAt"`;
    return InstanceRowsSchema.parse(rows)[0] ?? null;
  }

  /** Deletes the row only while it still holds this instance id, so a fresh registration survives. */
  async deleteIfInstance(instanceId: string): Promise<void> {
    await this.db.$executeRaw`DELETE FROM instance WHERE id = 1 AND instance_id = ${instanceId}`;
  }

  async recordHeartbeat(): Promise<void> {
    await this.db.$executeRaw`UPDATE instance SET last_heartbeat_at = now() WHERE id = 1`;
  }

  async recordEventsSent(): Promise<void> {
    await this.db.$executeRaw`UPDATE instance SET last_event_sent_at = now() WHERE id = 1`;
  }

  async recordUpdateNotice(notice: UpdateNotice): Promise<void> {
    await this.db.$executeRaw`
      UPDATE instance
      SET update_notice_version = ${notice.version}, update_notice_url = ${notice.url}, update_notice_at = ${notice.at}
      WHERE id = 1`;
  }
}

/** The repository's public surface, so a caller can be handed an in-memory stand-in. */
export type InstanceStore = { [K in keyof InstanceRepository]: InstanceRepository[K] };
