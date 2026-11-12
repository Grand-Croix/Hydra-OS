import { describe, expect, it } from 'vitest';
import { visibleOrganizationTabs } from '../organization-tabs';

const denyAll = () => false;
const allowAll = () => true;
const allow =
  (...keys: string[]) =>
  (resource: string, action: string) =>
    keys.includes(`${resource}:${action}`);

describe('visibleOrganizationTabs', () => {
  it('hides the event log from a member without access', () => {
    expect(visibleOrganizationTabs(denyAll).map((tab) => tab.title)).not.toContain('Event Log');
  });

  it('shows the event log to an admin holding event-log:access', () => {
    expect(visibleOrganizationTabs(allow('event-log:access')).map((tab) => tab.title)).toContain('Event Log');
  });

  it('leaves ungated tabs visible to a member with no permissions at all', () => {
    expect(visibleOrganizationTabs(denyAll).map((tab) => tab.title)).toEqual([
      'Members',
      'Roles',
      'API Keys',
      'Webhooks',
      'Settings',
    ]);
  });

  it('keeps the event log in its position rather than appending it', () => {
    expect(visibleOrganizationTabs(allowAll).map((tab) => tab.title)).toEqual([
      'Members',
      'Roles',
      'API Keys',
      'Webhooks',
      'Event Log',
      'Settings',
    ]);
  });
});
