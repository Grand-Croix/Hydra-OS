import { RequestSource } from '@repo/database';
import { describe, expect, it } from 'vitest';
import { buildContextEventWrite } from '../context-event-write';

const actor = {
  actorType: RequestSource.UI,
  actorId: 'user-1',
  actorLabel: 'ada@example.com',
  apiKeyId: null,
  apiKeyLabel: null,
};
const request = { method: 'POST', path: '/api/v1/service-users', ipAddress: '10.0.0.1', userAgent: 'vitest' };

function context(requestId: string | undefined) {
  return {
    organizationId: 'org-1',
    requestId,
    actorFields: () => actor,
    requestFields: () => request,
  };
}

const event = {
  resource: 'service-user',
  action: 'created',
  actionKey: 'service-user.created',
  targetId: 'su-1',
  targetLabel: 'ci-bot',
};

describe('buildContextEventWrite', () => {
  it('pins the organization, actor and request from the context as an evidence write', () => {
    expect(buildContextEventWrite(context('req-1'), { ...event, metadata: { roleId: 'role-1' } })).toEqual({
      organizationId: 'org-1',
      tier: 'EVIDENCE',
      resource: 'service-user',
      action: 'created',
      actionKey: 'service-user.created',
      ...actor,
      ...request,
      targetId: 'su-1',
      targetLabel: 'ci-bot',
      requestId: 'req-1',
      metadata: { roleId: 'role-1' },
    });
  });

  it('leaves metadata off and nulls a missing request id', () => {
    const write = buildContextEventWrite(context(undefined), event);

    expect(write).not.toHaveProperty('metadata');
    expect(write.requestId).toBeNull();
  });
});
