import type { Prisma, RequestSource } from '@repo/database';
import type { RequestFields } from 'src/common/context/context.service';
import type { EventLogService } from 'src/event-log/event-log.service';
import type { EventLogMetadata } from 'src/event-log/event-log.types';

/** apiKeyId/apiKeyLabel are optional so a caller with no api-key concept (SSO's pinned SYSTEM
 *  actor) can omit them entirely rather than writing explicit nulls. */
export interface MemberRoleChangedActor {
  actorType: RequestSource;
  actorId: string | null;
  actorLabel: string | null;
  apiKeyId?: string | null;
  apiKeyLabel?: string | null;
}

export interface MemberRoleChangedEvent {
  organizationId: string;
  membershipId: string;
  roleId: string;
  actor: MemberRoleChangedActor;
  request?: RequestFields;
  requestId: string | null;
  metadata?: EventLogMetadata;
}

/** Single EVIDENCE producer for a membership's role change, shared by the ordinary role-edit
 *  endpoints and SSO's own re-sync path so they can't drift into separate hand-maintained copies. */
export async function recordMemberRoleChanged(
  eventLog: EventLogService,
  tx: Prisma.TransactionClient,
  event: MemberRoleChangedEvent,
): Promise<void> {
  const member = await tx.member.findUniqueOrThrow({
    where: { id: event.membershipId },
    select: { userId: true, user: { select: { email: true } } },
  });

  await eventLog.recordInTransaction(tx, {
    organizationId: event.organizationId,
    tier: 'EVIDENCE',
    durability: 'ATOMIC',
    resource: 'member',
    action: 'role-changed',
    actionKey: 'member.role-changed',
    ...event.actor,
    ...(event.request ?? {}),
    targetId: event.membershipId,
    targetLabel: member.user.email,
    outcome: 'SUCCEEDED',
    requestId: event.requestId,
    metadata: { userId: member.userId, assignedRoleId: event.roleId, ...event.metadata },
  });
}
