import { Inject, Injectable } from '@nestjs/common';
import type { Session } from '@repo/auth';

import { OPERATOR_POLICY, type OperatorCandidateOrg, type OperatorPolicy } from './operator-policy';
import { STAFF_POLICY, type StaffCandidate, type StaffPolicy } from './staff-policy';

export type SessionFacts = Pick<StaffCandidate, 'sessionProviderId' | 'sessionCreatedAt'>;

export const NO_SESSION_FACTS: Readonly<SessionFacts> = Object.freeze({
  sessionProviderId: null,
  sessionCreatedAt: null,
});

export function sessionFactsOf(session: Pick<Session['session'], 'createdAt' | 'ssoProviderId'>): SessionFacts {
  return { sessionProviderId: session.ssoProviderId ?? null, sessionCreatedAt: session.createdAt };
}

export interface AudienceFacts extends Pick<StaffCandidate, 'userId' | 'authType' | 'onStaffHost'>, SessionFacts {
  organization: OperatorCandidateOrg & { id: string };
}

/** The facts of a session of the user that acts as the organization. */
export function sessionAudienceFacts(
  organization: AudienceFacts['organization'],
  userId: string,
  session: SessionFacts,
  onStaffHost: boolean,
): AudienceFacts {
  return { organization, userId, authType: 'session', ...session, onStaffHost };
}

/** The facts of a request with an API key of the user in the organization. A key has no session. */
export function apiKeyAudienceFacts(
  organization: AudienceFacts['organization'],
  userId: string,
  onStaffHost: boolean,
): AudienceFacts {
  return { organization, userId, authType: 'api-key', ...NO_SESSION_FACTS, onStaffHost };
}

export function staffCandidateFrom(facts: AudienceFacts): StaffCandidate {
  // the hub has no source yet for the member list or the staff key, so each is closed
  return {
    userId: facts.userId,
    memberOrganizationIds: [facts.organization.id],
    authType: facts.authType,
    sessionProviderId: facts.sessionProviderId,
    sessionCreatedAt: facts.sessionCreatedAt,
    onStaffHost: facts.onStaffHost,
    staffKey: false,
  };
}

export function isStaffFor(staffPolicy: StaffPolicy, facts: AudienceFacts): boolean {
  return staffPolicy.isStaff(staffCandidateFrom(facts));
}

export function isOperatorAudienceFor(
  operatorPolicy: OperatorPolicy,
  staffPolicy: StaffPolicy,
  facts: AudienceFacts,
): boolean {
  return operatorPolicy.isInstanceOperator(facts.organization) || isStaffFor(staffPolicy, facts);
}

/** The organization that a session request of one of its members acts as, whatever its active organization is. */
export function pinnedStaffOrganizationId(staffPolicy: StaffPolicy, onStaffHost: boolean): string | null {
  return onStaffHost ? staffPolicy.staffOrganizationId() : null;
}

@Injectable()
export class OperatorAudienceService {
  constructor(
    @Inject(OPERATOR_POLICY) private readonly operatorPolicy: OperatorPolicy,
    @Inject(STAFF_POLICY) private readonly staffPolicy: StaffPolicy,
  ) {}

  isStaff(facts: AudienceFacts): boolean {
    return isStaffFor(this.staffPolicy, facts);
  }

  isOperatorAudience(facts: AudienceFacts): boolean {
    return isOperatorAudienceFor(this.operatorPolicy, this.staffPolicy, facts);
  }

  pinnedStaffOrganizationId(onStaffHost: boolean): string | null {
    return pinnedStaffOrganizationId(this.staffPolicy, onStaffHost);
  }
}
