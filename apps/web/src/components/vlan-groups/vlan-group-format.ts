import type { VlanGroup } from '@repo/api-client';

export function vidRange(group: Pick<VlanGroup, 'minVid' | 'maxVid'>): string {
  return `${group.minVid}–${group.maxVid}`;
}
