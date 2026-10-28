import { RequestSource } from '@repo/database';

export interface PowerControlDeploymentJob {
  jobId: string;
  userId: string;
  organizationId: string;
  deviceId: string;
  operation: 'on' | 'off';
  source: RequestSource;
}
