import type { ServerTab } from '@repo/domain-ui/hooks/server-tabs';

export const CONNECTIONS_PATH = '/dcim/connections';

/** Each segment must have a matching route under this folder; `-connection-tabs.spec.ts` checks that. */
export const CONNECTION_TABS: readonly ServerTab[] = [
  { name: 'Cables', segment: 'cables' },
  { name: 'Interface Connections', segment: 'interfaces' },
  { name: 'Console Connections', segment: 'console' },
  { name: 'Power Connections', segment: 'power' },
];
