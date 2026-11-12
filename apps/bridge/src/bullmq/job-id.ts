export type JobIdDeviceId = string | number;

export function makeJobId(deviceId: JobIdDeviceId, suffix: string): string {
  return `${deviceId}-${suffix}`;
}

export function resolveSagaJobId(args: {
  jobId?: string;
  deviceId: JobIdDeviceId;
  sagaName: string;
  planId: string;
}): string {
  return args.jobId ?? makeJobId(args.deviceId, `${args.sagaName}-${args.planId}`);
}
