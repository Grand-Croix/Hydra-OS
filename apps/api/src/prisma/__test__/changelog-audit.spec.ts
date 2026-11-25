import { RequestSource } from '@repo/database';
import type { ChangelogAuditQuery } from '@repo/database/changelog-audit';
import { changelogRequestHasTransaction, openAuditedTransaction } from '@repo/database/extensions/changelog-audit';
import { describe, expect, it, vi } from 'vitest';
import { changelogActorFromContext } from '../changelog-actor';

describe('changelog actor context', () => {
  it('leaves a session with no request to the database role', () => {
    expect(
      changelogActorFromContext({
        requestId: undefined,
        resolveActor: () => {
          throw new Error('resolveActor');
        },
        organizationIdOrUndefined: 'org-1',
      }),
    ).toBeNull();
  });

  it('copies the request actor and organization', () => {
    expect(
      changelogActorFromContext({
        requestId: 'req-1',
        resolveActor: () => ({ actorId: 'user-1', actorType: RequestSource.UI }),
        organizationIdOrUndefined: 'org-1',
      }),
    ).toEqual({ actorId: 'user-1', actorType: RequestSource.UI, organizationId: 'org-1' });
  });

  it('keeps a system actor with no organization', () => {
    expect(
      changelogActorFromContext({
        requestId: 'req-1',
        resolveActor: () => ({ actorId: null, actorType: RequestSource.SYSTEM }),
        organizationIdOrUndefined: undefined,
      }),
    ).toEqual({ actorId: null, actorType: RequestSource.SYSTEM, organizationId: null });
  });
});

describe('changelog transaction detection', () => {
  it('treats interactive and batch transactions as already open', () => {
    expect(changelogRequestHasTransaction({ __internalParams: { transaction: { kind: 'itx' } } })).toBe(true);
    expect(changelogRequestHasTransaction({ __internalParams: { transaction: { kind: 'batch' } } })).toBe(true);
    expect(changelogRequestHasTransaction({})).toBe(false);
    expect(changelogRequestHasTransaction({ __internalParams: {} })).toBe(false);
  });
});

describe('openAuditedTransaction', () => {
  it('sets the actor on the transaction the write will use', async () => {
    const executeRaw = vi.fn(async (_query: ChangelogAuditQuery) => 0);
    const tx = await openAuditedTransaction(
      async () => ({ executeRaw }),
      () => ({
        actorId: 'user-1',
        actorType: RequestSource.API,
        organizationId: 'org-1',
      }),
    );
    expect(tx.executeRaw).toBe(executeRaw);
    expect(executeRaw).toHaveBeenCalledWith({
      sql: 'SELECT set_config($1, $2, true), set_config($3, $4, true), set_config($5, $6, true)',
      args: ['brokkr.actor_id', 'user-1', 'brokkr.actor_type', RequestSource.API, 'brokkr.organization_id', 'org-1'],
      argTypes: [
        { scalarType: 'string', arity: 'scalar' },
        { scalarType: 'string', arity: 'scalar' },
        { scalarType: 'string', arity: 'scalar' },
        { scalarType: 'string', arity: 'scalar' },
        { scalarType: 'string', arity: 'scalar' },
        { scalarType: 'string', arity: 'scalar' },
      ],
    });
  });

  it('does not set an actor when the request has no context', async () => {
    const executeRaw = vi.fn(async (_query: ChangelogAuditQuery) => 0);
    await openAuditedTransaction(
      async () => ({ executeRaw }),
      () => null,
    );
    expect(executeRaw).not.toHaveBeenCalled();
  });
});
