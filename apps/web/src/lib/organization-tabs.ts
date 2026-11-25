import type { NavTab } from '@repo/ui/lib/nav';

export interface OrganizationTab extends NavTab {
  permission?: { resource: string; action: string };
}

export const ORGANIZATION_TABS: OrganizationTab[] = [
  { title: 'Members', url: '/organizations/members' },
  { title: 'Roles', url: '/organizations/roles' },
  { title: 'API Keys', url: '/organizations/api-keys' },
  {
    title: 'Service Users',
    url: '/organizations/service-users',
    permission: { resource: 'service-user', action: 'read' },
  },
  { title: 'Webhooks', url: '/organizations/webhooks' },
  { title: 'Event Log', url: '/organizations/event-log', permission: { resource: 'event-log', action: 'access' } },
  { title: 'Settings', url: '/organizations/settings' },
];

export function visibleOrganizationTabs(can: (resource: string, action: string) => boolean): OrganizationTab[] {
  return ORGANIZATION_TABS.filter((tab) => !tab.permission || can(tab.permission.resource, tab.permission.action));
}
