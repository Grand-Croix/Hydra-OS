import { organizationSsoProviderId } from '@hydrahost/plugin-sdk';

import type { StaffPolicy } from '../staff-policy';

export function ssoStaffRuleFor(staffOrganizationId: string): StaffPolicy {
  const providerId = organizationSsoProviderId(staffOrganizationId);
  return {
    staffOrganizationId: () => staffOrganizationId,
    isStaff: (candidate) =>
      candidate.authType === 'session' &&
      candidate.onStaffHost &&
      candidate.memberOrganizationIds.includes(staffOrganizationId) &&
      candidate.sessionProviderId === providerId &&
      candidate.sessionCreatedAt instanceof Date,
  };
}
