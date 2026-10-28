import type { ServerTab } from '@repo/domain-ui/hooks/server-tabs';

export const REGION_TABS: readonly ServerTab[] = [
  { name: 'Overview', segment: '' },
  { name: 'Zones', segment: 'zones' },
  { name: 'Metadata', segment: 'metadata' },
];
