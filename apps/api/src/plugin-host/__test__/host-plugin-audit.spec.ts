import { RequestSource } from '@repo/database';
import { describe, expect, it } from 'vitest';

import type { ContextService } from '../../common/context/context.service';
import type { EventLogWrite } from '../../event-log/event-log.types';
import { createPluginAudit } from '../host-plugin-audit';

type AuditContext = Pick<ContextService, 'organizationId' | 'actorFields' | 'requestFields' | 'requestId' | 'isStaff'>;

function requestContext(overrides: Partial<AuditContext> = {}): AuditContext {
  return {
    organizationId: 'org-1',
    actorFields: () => ({
      actorType: RequestSource.UI,
      actorId: 'user-1',
      actorLabel: 'caller@example.com',
      apiKeyId: null,
      apiKeyLabel: null,
    }),
    requestFields: () => ({
      method: 'POST',
      path: '/api/v1/plugins/probe/servers',
      ipAddress: '10.0.0.1',
      userAgent: 'vitest',
    }),
    requestId: 'req-1',
    isStaff: false,
    ...overrides,
  };
}

function recordingEventLog() {
  const writes: EventLogWrite[] = [];
  return {
    writes,
    record: async (write: EventLogWrite): Promise<void> => {
      writes.push(write);
    },
  };
}

describe('createPluginAudit', () => {
  it('writes one evidence row with the plugin id in the action key', async () => {
    const eventLog = recordingEventLog();
    const audit = createPluginAudit(eventLog, requestContext(), 'probe');

    await audit.record({
      action: 'servers.decommission',
      target: { type: 'device', id: 'd-1' },
      metadata: { reason: 'rma' },
    });

    expect(eventLog.writes).toEqual([
      {
        organizationId: 'org-1',
        tier: 'EVIDENCE',
        durability: 'POST_COMMIT',
        resource: 'plugin.probe',
        action: 'servers.decommission',
        actionKey: 'plugin.probe.servers.decommission',
        actorType: RequestSource.UI,
        actorId: 'user-1',
        actorLabel: 'caller@example.com',
        apiKeyId: null,
        apiKeyLabel: null,
        targetId: 'd-1',
        targetLabel: 'device',
        outcome: 'SUCCEEDED',
        requestId: 'req-1',
        method: 'POST',
        path: '/api/v1/plugins/probe/servers',
        ipAddress: '10.0.0.1',
        userAgent: 'vitest',
        metadata: { reason: 'rma', pluginId: 'probe', isStaff: false },
      },
    ]);
  });

  it('uses the organization of the entry when one is given', async () => {
    const eventLog = recordingEventLog();
    const audit = createPluginAudit(eventLog, requestContext(), 'probe');

    await audit.record({ action: 'servers.decommission', organizationId: 'org-2' });

    expect(eventLog.writes.map((write) => write.organizationId)).toEqual(['org-2']);
  });

  it('defaults to the organization of the request', async () => {
    const eventLog = recordingEventLog();
    const audit = createPluginAudit(eventLog, requestContext({ organizationId: 'org-9' }), 'probe');

    await audit.record({ action: 'servers.decommission' });

    expect(eventLog.writes).toMatchObject([{ organizationId: 'org-9', targetId: null, targetLabel: null }]);
  });

  it('adds the staff fact and the plugin id to the metadata and keeps caller keys', async () => {
    const eventLog = recordingEventLog();
    const audit = createPluginAudit(eventLog, requestContext({ isStaff: true }), 'probe');

    await audit.record({
      action: 'servers.decommission',
      metadata: { reason: 'rma', ticket: 42, pluginId: 'other' },
    });

    expect(eventLog.writes.map((write) => write.metadata)).toEqual([
      { reason: 'rma', ticket: 42, pluginId: 'probe', isStaff: true },
    ]);
  });

  it('rejects an action that is not dot-separated lower-case words', async () => {
    const eventLog = recordingEventLog();
    const audit = createPluginAudit(eventLog, requestContext(), 'probe');

    await expect(audit.record({ action: 'Servers Decommission' })).rejects.toThrow(/probe/);
    expect(eventLog.writes).toEqual([]);
  });

  it('rejects when the event log write fails', async () => {
    const failure = new Error('event log unavailable');
    const audit = createPluginAudit(
      {
        record: async () => {
          throw failure;
        },
      },
      requestContext(),
      'probe',
    );

    await expect(audit.record({ action: 'servers.decommission' })).rejects.toBe(failure);
  });
});
