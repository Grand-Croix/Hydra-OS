import type { ServerTab } from '@repo/domain-ui/hooks/server-tabs';

export const FACILITY_TABS: readonly ServerTab[] = [
  { name: 'Overview', segment: '' },
  { name: 'Colocations', segment: 'colocations' },
  { name: 'Contacts', segment: 'contacts' },
  { name: 'Metadata', segment: 'metadata' },
];
