import type { StaffCandidate, StaffPolicy } from '@hydrahost/plugin-sdk';

export type { StaffCandidate, StaffPolicy };

export const STAFF_POLICY = 'STAFF_POLICY';

export interface HubStaffPolicy extends StaffPolicy {
  /** true when a plugin provides the contract */
  isBound(): boolean;
}

export class NoStaffPolicy implements StaffPolicy {
  staffOrganizationId(): string | null {
    return null;
  }

  isStaff(): boolean {
    return false;
  }
}
