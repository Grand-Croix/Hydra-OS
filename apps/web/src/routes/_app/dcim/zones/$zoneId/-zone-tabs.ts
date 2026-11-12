import type { ServerTab } from '@repo/domain-ui/hooks/server-tabs';

/** Each segment must have a matching route under this folder; `-zone-tabs.spec.ts` checks that. */
export const ZONE_TABS: readonly ServerTab[] = [
  { name: 'Overview', segment: '' },
  { name: 'Contacts', segment: 'contacts' },
  { name: 'Network', segment: 'network' },
  { name: 'DNS', segment: 'dns' },
  { name: 'Access', segment: 'access' },
  { name: 'Service tuning', segment: 'service-tuning' },
  { name: 'Metadata', segment: 'metadata' },
  { name: 'Telemetry', segment: 'telemetry' },
];
