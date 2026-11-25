import { Inject, Injectable } from '@nestjs/common';
import type {
  BootExpected,
  CommissioningBootTrailQuery,
  CommissioningBootTrailResponse,
  JobLogsQuery,
  JobLogsResponse,
  LifecycleJobEventsResponse,
  LifecycleJobSummary,
  PaginationQuery,
  ZoneBootReadiness,
  ZoneControllerDhcpHealth,
} from '@repo/api-client';
import { JobType } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import {
  type BootTrailCandidate,
  BootTrailReader,
  listZoneServingPrefixes,
  readPrefixGateway,
  zoneBootReadiness,
} from '@repo/device-domain';
import { JobLogStreamReader, LifecycleJobRecord, toLifecycleJobSummary } from '@repo/lifecycle';
import type Redis from 'ioredis';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { REDIS_CLIENT } from 'src/common/redis';
import { readZoneDhcpHealth } from 'src/dcim-zctrls/zone-dhcp-health.reader';
import { LifecycleJobEventsService } from 'src/jobs/lifecycle-job-events.service';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import {
  type CommissioningZone,
  requireCommissioningZone,
  requireOperatorCommissioningZone,
} from './commissioning-gate';
import { DiscoveryPendingReader } from './discovery-pending.reader';
import { requireZoneEnrichmentJob } from './zone-enrichment-job';

/** The read side of onboarding: what the zone and a machine with no Device row can tell an operator before and after an enrich attempt. */
@Injectable()
export class CommissioningDiagnosticsService {
  private readonly trailReader: BootTrailReader;
  private readonly logReader: JobLogStreamReader;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    protected readonly prisma: PrismaClient,
    private readonly contextService: ContextService,
    private readonly pendingReader: DiscoveryPendingReader,
    private readonly jobEvents: LifecycleJobEventsService,
    @Logger(CommissioningDiagnosticsService.name) private readonly logger: LoggerService,
  ) {
    this.trailReader = new BootTrailReader(redis, prisma);
    this.logReader = new JobLogStreamReader(redis, logger);
  }

  protected async requireZone(zoneId: string): Promise<CommissioningZone> {
    return requireCommissioningZone(this.contextService, this.prisma, zoneId);
  }

  async getPreflight(zoneId: string): Promise<ZoneBootReadiness> {
    const { organizationId } = await this.requireZone(zoneId);
    const checkedAt = new Date().toISOString();
    const zctrls = await this.readZctrls(zoneId);
    const serving = await listZoneServingPrefixes(this.prisma, { zoneId, organizationId });
    const prefixes = await Promise.all(
      serving.map(async (prefix) => ({
        ...prefix,
        gateway: await readPrefixGateway(this.prisma, { prefixId: prefix.id, organizationId }),
      })),
    );
    return zoneBootReadiness({ zoneId, zctrls, prefixes, checkedAt });
  }

  // a redis outage is an unevaluated check, not a zone with no zone controller
  private async readZctrls(zoneId: string): Promise<ZoneControllerDhcpHealth[] | null> {
    try {
      return await readZoneDhcpHealth(this.redis, zoneId);
    } catch (error) {
      this.logger.warn(`Zone controller presence unreadable for zone ${zoneId}: ${getErrorMessage(error)}`);
      return null;
    }
  }

  async getBootTrail(zoneId: string, query: CommissioningBootTrailQuery): Promise<CommissioningBootTrailResponse> {
    await this.requireZone(zoneId);
    const queryMacs = (query.macs ?? '')
      .split(',')
      .map((mac) => mac.trim())
      .filter((mac) => mac.length > 0);
    const record = await this.findPendingRecord(zoneId, { bmcIp: query.bmcIp, macs: queryMacs });
    // the pending record proves its MAC leased an address, so it leads the caller's candidates
    const candidates: BootTrailCandidate[] = [
      ...(record?.mac ? [{ mac: record.mac, source: 'address' as const }] : []),
      ...queryMacs.map((mac) => ({ mac, source: 'name-order' as const })),
    ];
    const expected: BootExpected = query.expectedSince
      ? { expected: true, since: query.expectedSince, reason: 'active-job' }
      : { expected: false, since: null, reason: 'none' };
    const read = await this.trailReader.readForCandidates(zoneId, candidates, expected);
    return {
      zoneId,
      bmcIp: query.bmcIp ?? null,
      ...read,
      evaluated: { bootTrail: read.trail.readError === null, gateway: false },
    };
  }

  // the trail read reports the same outage as readError, so a failed index read costs only the record's MAC
  private async findPendingRecord(zoneId: string, target: { bmcIp?: string; macs: string[] }) {
    try {
      const index = await this.pendingReader.readIndex(zoneId);
      return this.pendingReader.findFor(index, target);
    } catch (error) {
      this.logger.warn(`Pending discovery store unreadable for zone ${zoneId}: ${getErrorMessage(error)}`);
      return null;
    }
  }

  async listAttempts(zoneId: string, query: PaginationQuery): Promise<PaginatedResult<LifecycleJobSummary>> {
    await this.requireZone(zoneId);
    const page = await LifecycleJobRecord.findPageByTargetUnscoped(query, { zoneId, jobType: JobType.Enrichment });
    return { ...page, data: page.data.map(toLifecycleJobSummary) };
  }

  async listAttemptEvents(zoneId: string, jobId: string): Promise<LifecycleJobEventsResponse> {
    await this.requireZone(zoneId);
    await requireZoneEnrichmentJob(zoneId, jobId);
    return this.jobEvents.read(jobId);
  }

  async getAttemptLogs(zoneId: string, jobId: string, query: JobLogsQuery): Promise<JobLogsResponse> {
    await this.requireZone(zoneId);
    await requireZoneEnrichmentJob(zoneId, jobId);
    // an enrichment job has no device row; its hub and zone controller log lines are keyed under the zone
    const page = await this.logReader.readPage(zoneId, jobId, query.cursor, query.limit);
    const audit = this.contextService.buildAuditPayload();
    this.logger.log(`Attempt logs read: zone=${zoneId} job=${jobId} actor=${audit.triggeredBy}`);
    return page;
  }
}

@Injectable()
export class OperatorCommissioningDiagnosticsService extends CommissioningDiagnosticsService {
  protected override async requireZone(zoneId: string): Promise<CommissioningZone> {
    return requireOperatorCommissioningZone(this.prisma, zoneId);
  }
}
