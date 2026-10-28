import type { ServerTab } from '@repo/domain-ui/hooks/server-tabs';

export const COLOCATION_TABS: readonly ServerTab[] = [
  { name: 'Zones', segment: '' },
  { name: 'Contacts', segment: 'contacts' },
  { name: 'Metadata', segment: 'metadata' },
];
