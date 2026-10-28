import { NotFoundException } from '@nestjs/common';
import { JobType } from '@repo/database';
import { LifecycleJobRecord } from '@repo/lifecycle';

// The plan id is the Enrichment lifecycle job id; requiring that row keeps a device or another zone's job
// id from reaching this zone's saga plan, queues, events and logs through the commissioning endpoints.
export async function requireZoneEnrichmentJob(zoneId: string, jobId: string): Promise<LifecycleJobRecord> {
  const job: LifecycleJobRecord | null = await LifecycleJobRecord.findByIdUnscoped(jobId);
  if (!job || job.data.jobType !== JobType.Enrichment || job.systemZoneId() !== zoneId) {
    throw new NotFoundException(`Enrichment plan ${jobId} not found`);
  }
  return job;
}
