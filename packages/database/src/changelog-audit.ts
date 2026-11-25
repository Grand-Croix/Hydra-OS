import type { RequestSource } from '../generated/js/client.js';

export const CHANGELOG_ACTOR_ID = 'brokkr.actor_id';
export const CHANGELOG_ACTOR_TYPE = 'brokkr.actor_type';
export const CHANGELOG_ORGANIZATION_ID = 'brokkr.organization_id';

export interface ChangelogAuditActor {
  actorId: string | null;
  actorType: RequestSource;
  organizationId: string | null;
}

export interface ChangelogAuditQuery {
  sql: string;
  args: string[];
  argTypes: Array<{ scalarType: 'string'; arity: 'scalar' }>;
}

function textArg(): ChangelogAuditQuery['argTypes'][number] {
  return { scalarType: 'string', arity: 'scalar' };
}

export function changelogAuditQuery(actor: ChangelogAuditActor): ChangelogAuditQuery {
  return {
    sql: 'SELECT set_config($1, $2, true), set_config($3, $4, true), set_config($5, $6, true)',
    args: [
      CHANGELOG_ACTOR_ID,
      actor.actorId ?? '',
      CHANGELOG_ACTOR_TYPE,
      actor.actorType,
      CHANGELOG_ORGANIZATION_ID,
      actor.organizationId ?? '',
    ],
    argTypes: [textArg(), textArg(), textArg(), textArg(), textArg(), textArg()],
  };
}

export async function applyChangelogAuditSettings(
  executeRaw: (query: ChangelogAuditQuery) => Promise<unknown>,
  actor: ChangelogAuditActor,
): Promise<void> {
  // Transaction-local so a pooled connection cannot leak the previous actor.
  await executeRaw(changelogAuditQuery(actor));
}
