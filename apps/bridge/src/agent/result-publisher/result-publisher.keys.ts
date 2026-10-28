export const WORK_KEY_SUFFIXES = {
  result: 'work:result:',
  progress: 'work:progress:',
  partial: 'work:partial:',
  dispatchMeta: 'work:dispatch:',
} as const;
export const RESULT_KEY_SUFFIX = WORK_KEY_SUFFIXES.result;
export const PROGRESS_KEY_SUFFIX = WORK_KEY_SUFFIXES.progress;
export const PARTIAL_KEY_SUFFIX = WORK_KEY_SUFFIXES.partial;
export const DISPATCH_META_KEY_SUFFIX = WORK_KEY_SUFFIXES.dispatchMeta;
export const RESULT_CHANNEL_SUFFIX = 'work:result:channel';

type WorkKeyKind = keyof typeof WORK_KEY_SUFFIXES;

export function joinZoneKey(zonePrefix: string, suffix: string): string {
  if (zonePrefix) return `${zonePrefix}:${suffix}`;
  return suffix;
}

function workKey(kind: WorkKeyKind, zonePrefix: string, workId: string): string {
  return joinZoneKey(zonePrefix, `${WORK_KEY_SUFFIXES[kind]}${workId}`);
}

export function resultKey(zonePrefix: string, workId: string): string {
  return workKey('result', zonePrefix, workId);
}

export function progressKey(zonePrefix: string, workId: string): string {
  return workKey('progress', zonePrefix, workId);
}

export function partialKey(zonePrefix: string, workId: string): string {
  return workKey('partial', zonePrefix, workId);
}

export function dispatchMetaKey(zonePrefix: string, workId: string): string {
  return workKey('dispatchMeta', zonePrefix, workId);
}

export function resultChannel(zonePrefix: string): string {
  return joinZoneKey(zonePrefix, RESULT_CHANNEL_SUFFIX);
}

// every work id of a plan starts with `${planId}:`, and every family an accessor above writes is in the catalog
export function workKeyPatternsForPlan(zonePrefix: string, planId: string): string[] {
  return Object.values(WORK_KEY_SUFFIXES).map((suffix) => joinZoneKey(zonePrefix, `${suffix}${planId}:*`));
}
