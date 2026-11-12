import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@repo/database';
import type { ContextService } from 'src/common/context/context.service';
import type { EventLogService } from 'src/event-log/event-log.service';
import { describe, expect, it, vi } from 'vitest';
import { CascadeDeleteAudit, type RemovedRecord } from '../cascade-delete-audit.service';

function makeAudit(permissions: string[] = ['dcim:delete', 'ipam:delete']) {
  const granted = new Set(permissions);
  const context = {
    organizationId: 'org-1',
    requestId: 'req-1',
    requirePermission: vi.fn((resource: string, action: string) => {
      if (!granted.has(`${resource}:${action}`)) throw new ForbiddenException();
      return `intent:${resource}:${action}`;
    }),
    hasPermission: vi.fn((resource: string, action: string) => granted.has(`${resource}:${action}`)),
    resolveActor: vi.fn(() => ({ actorId: 'user-1', actorType: 'UI' })),
    actorFields: vi.fn(() => ({ actorType: 'UI', actorId: 'user-1', actorLabel: 'owner@example.com' })),
    requestFields: vi.fn(() => ({ method: 'DELETE', path: '/api/v1/dcim/interfaces/if-1', ipAddress: null, userAgent: null })),
    finalizeIntents: vi.fn(),
  };
  const eventLog = { recordInTransaction: vi.fn() };
  const audit = new CascadeDeleteAudit(
    context as unknown as ContextService,
    eventLog as unknown as EventLogService,
  );
  return { audit, context, eventLog };
}

const root: RemovedRecord = {
  table: 'Interface',
  resource: 'dcim',
  id: 'if-1',
  label: 'eth0',
  before: { id: 'if-1', name: 'eth0' },
  after: null,
};
const cable: RemovedRecord = {
  table: 'Cable',
  resource: 'dcim',
  id: 'cable-1',
  label: 'uplink',
  before: { id: 'cable-1', label: 'uplink' },
  after: null,
};

describe('CascadeDeleteAudit', () => {
  it('checks each permission once and hands back the intents to supersede', () => {
    const { audit, context } = makeAudit();

    expect(audit.requirePermissions(['dcim:delete', 'ipam:delete', 'dcim:delete'])).toEqual([
      'intent:dcim:delete',
      'intent:ipam:delete',
    ]);
    expect(context.requirePermission).toHaveBeenCalledTimes(2);
  });

  it('refuses when any permission is missing', () => {
    const { audit } = makeAudit(['dcim:delete']);

    expect(() => audit.requirePermissions(['dcim:delete', 'ipam:delete'])).toThrow(ForbiddenException);
    expect(() => audit.assertPermitted(['dcim:delete', 'ipam:delete'])).toThrow(
      'You do not have permission to perform this action (requires ipam:delete)',
    );
  });

  it('writes a changelog row per removed record with the delete as an empty after', async () => {
    const { audit } = makeAudit();
    const tx = { changelog: { create: vi.fn() } };

    await audit.recordChangelog(tx as unknown as Prisma.TransactionClient, [root, cable]);

    expect(tx.changelog.create).toHaveBeenCalledTimes(2);
    expect(tx.changelog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tableName: 'Cable',
        pk: 'cable-1',
        after: Prisma.JsonNull,
        organizationId: 'org-1',
        actorId: 'user-1',
        actorType: 'UI',
      }),
    });
  });

  it('writes an atomic delete event per removed record in the cascade transaction, naming the root on the rest', async () => {
    const { audit, eventLog } = makeAudit();
    const tx = { kind: 'tx' } as unknown as Prisma.TransactionClient;

    await audit.recordEvents(tx, [root, cable], root);

    expect(eventLog.recordInTransaction).toHaveBeenCalledTimes(2);
    expect(eventLog.recordInTransaction).toHaveBeenNthCalledWith(
      1,
      tx,
      expect.objectContaining({
        durability: 'ATOMIC',
        actionKey: 'dcim.delete',
        targetId: 'if-1',
        outcome: 'SUCCEEDED',
        requestId: 'req-1',
        metadata: { recordType: 'Interface', forced: true },
      }),
    );
    expect(eventLog.recordInTransaction).toHaveBeenNthCalledWith(
      2,
      tx,
      expect.objectContaining({
        targetId: 'cable-1',
        targetLabel: 'uplink',
        metadata: { recordType: 'Cable', cascadeOf: 'if-1', cascadeOfType: 'Interface' },
      }),
    );
  });

  it('supersedes the gate intents so the request interceptor does not log them again', () => {
    const { audit, context } = makeAudit();

    audit.supersede(['intent:dcim:delete']);

    expect(context.finalizeIntents).toHaveBeenCalledWith(['intent:dcim:delete']);
  });
});
