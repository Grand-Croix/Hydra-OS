import { Inject, Injectable } from '@nestjs/common';
import { JobType } from '@repo/database';
import { SYSTEM_JOB_SAGAS } from '@repo/lifecycle';
import type { LiveOsSlug } from '@repo/utils';
import { Logger } from 'src/common/decorators/logger.decorator';
import { type SealedSecretEnvelope } from 'src/device-secret/device-secret.service';
import { LifecycleService } from 'src/lifecycle/lifecycle.service';
import { LoggerService } from 'src/logger/logger.service';
import { bmcSecretDispatchFields } from '../device-context.service';
import { LiveOsReader } from '../device-record/live-os.reader';
import { ZctrlQueueService } from '../queue/zctrl-queue.service';

@Injectable()
export class ZctrlEnrichmentService {
  constructor(
    @Inject(ZctrlQueueService) private readonly zctrlQueueService: Pick<ZctrlQueueService, 'enqueueSagaJob'>,
    @Inject(LifecycleService) private readonly lifecycleService: Pick<LifecycleService, 'runSystem'>,
    @Inject(LiveOsReader) private readonly liveOsReader: Pick<LiveOsReader, 'forZone'>,
    @Logger(ZctrlEnrichmentService.name)
    private readonly logger: LoggerService,
  ) {}

  /** The BMC seal is keyed by the plan id, which the lifecycle row mints, so the caller seals inside the dispatch. */
  async startEnrichment(
    zoneId: string,
    bmcIp: string,
    sealBmcSecret: (planId: string) => Promise<SealedSecretEnvelope>,
    liveOs?: LiveOsSlug,
  ): Promise<{ success: true; planId: string }> {
    // a scanned BMC has no device record, so without live_os the zone controller boots its own default, not the zone's
    const liveOsSlug = liveOs ?? (await this.liveOsReader.forZone(zoneId)).slug;
    const job = await this.lifecycleService.runSystem({
      jobType: JobType.Enrichment,
      deviceId: null,
      zoneId,
      source: 'manual',
      dispatch: async (planId) => {
        const sagaPayload = {
          bmc_ip: bmcIp,
          device_id: planId,
          ...bmcSecretDispatchFields(await sealBmcSecret(planId)),
          command: 'reliable_boot',
          boot_device: 'pxe',
          live_os: liveOsSlug,
        };
        // the zone id rides in the device slot: there is no Device row, and the local-lab queue readers key on it
        await this.zctrlQueueService.enqueueSagaJob(
          zoneId,
          SYSTEM_JOB_SAGAS[JobType.Enrichment],
          planId,
          sagaPayload,
          zoneId,
        );
        this.logger.log(`enrich_via_pxe saga enqueued: zone=${zoneId}, planId=${planId}`, planId);
      },
    });

    return { success: true, planId: job.data.id };
  }
}
