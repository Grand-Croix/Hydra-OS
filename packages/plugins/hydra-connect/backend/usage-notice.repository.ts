import { PLUGIN_SCHEMA_DB, type PluginSchemaDb } from '@hydrahost/plugin-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

const DismissedRowsSchema = z.array(z.object({ dismissedAt: z.date() }));

/** The singleton dismissal row (id = 1) of the usage-data notice. */
@Injectable()
export class UsageNoticeRepository {
  constructor(@Inject(PLUGIN_SCHEMA_DB) private readonly db: PluginSchemaDb) {}

  async dismissedAt(): Promise<Date | null> {
    const rows = await this.db.$queryRaw<unknown>`SELECT dismissed_at AS "dismissedAt" FROM usage_notice WHERE id = 1`;
    return DismissedRowsSchema.parse(rows)[0]?.dismissedAt ?? null;
  }

  /** Keeps the first dismissal time. */
  async dismiss(): Promise<void> {
    await this.db.$executeRaw`INSERT INTO usage_notice (id) VALUES (1) ON CONFLICT (id) DO NOTHING`;
  }
}

export type UsageNoticeStore = { [K in keyof UsageNoticeRepository]: UsageNoticeRepository[K] };
