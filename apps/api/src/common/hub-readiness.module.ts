import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient as DatabaseClient } from '@repo/database';
import {
  HUB_READINESS_DATABASE,
  HUB_READINESS_PROBE_LIMIT_MS,
  HubReadinessService,
  type HubReadinessDatabase,
} from './hub-readiness.service';

// above each probe interval of the job file, so the one connection stays open from probe to probe
export const HUB_READINESS_IDLE_LIMIT_MS = 60_000;

// One connection of its own, so a busy app pool does not read as a down database. The connect and the
// query each end at the limit, and a query that is late loses its connection.
export function createHubReadinessDatabase(
  connectionString: string,
  limitMs = HUB_READINESS_PROBE_LIMIT_MS,
  idleLimitMs = HUB_READINESS_IDLE_LIMIT_MS,
): HubReadinessDatabase {
  return new DatabaseClient({
    adapter: new PrismaPg({
      connectionString,
      max: 1,
      connectionTimeoutMillis: limitMs,
      query_timeout: limitMs,
      idleTimeoutMillis: idleLimitMs,
      application_name: 'hydraos-hub-readiness',
    }),
  });
}

@Module({
  providers: [
    {
      provide: HUB_READINESS_DATABASE,
      useFactory: (config: ConfigService) => createHubReadinessDatabase(config.getOrThrow<string>('DATABASE_URL')),
      inject: [ConfigService],
    },
    HubReadinessService,
  ],
  exports: [HubReadinessService],
})
export class HubReadinessModule {}
