import { JobType, LifecycleJobPhase, RequestSource } from '@repo/database';
import { LifecycleJobRecord } from '@repo/lifecycle';
import { BridgeResultsConsumer, type ProcessableJob } from '../bridge-results.consumer';

export class TestableConsumer extends BridgeResultsConsumer {
  invoke(job: ProcessableJob): Promise<void> {
    return this.processResult(job);
  }
}

export function provisionJob(id: string, deviceId: string): LifecycleJobRecord {
  return LifecycleJobRecord.build({
    id,
    jobType: JobType.Provision,
    phase: LifecycleJobPhase.RUNNING,
    deviceId,
    deploymentId: null,
    organizationId: null,
    performedBy: null,
    source: RequestSource.API,
    payload: {},
  });
}
