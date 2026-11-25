import type { RequestSource } from '@repo/database';
import type { ChangelogAuditActor } from '@repo/database/changelog-audit';

export function changelogActorFromContext(context: {
  requestId: string | undefined;
  resolveActor(): { actorId: string | null; actorType: RequestSource };
  organizationIdOrUndefined: string | undefined;
}): ChangelogAuditActor | null {
  if (context.requestId === undefined) return null;
  const actor = context.resolveActor();
  return {
    actorId: actor.actorId,
    actorType: actor.actorType,
    organizationId: context.organizationIdOrUndefined ?? null,
  };
}
