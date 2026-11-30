import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { NotificationSchema } from '@repo/api-client';
import { Prisma, UserKind } from '@repo/database';
import { AuthType } from 'src/auth/identity-context';
import { ContextService } from 'src/common/context/context.service';
import { EmailService } from 'src/email/email.service';
import { RedisPubSubService } from 'src/events/redis-pubsub.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NotificationService } from '../notification.service';

const USER_ID = 'user-1';
const OTHER_USER_ID = 'user-2';

function knownRequestError(code: string) {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code,
    clientVersion: 'test',
  });
}

describe('NotificationService', () => {
  let service: NotificationService;

  const mockPrisma = {
    notification: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
    organization: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
    notificationPreference: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  };

  const mockContext = {
    identity: { authType: AuthType.Session },
    userId: USER_ID,
  };

  const mockEmail = {
    send: {
      inAppNotification: vi.fn().mockResolvedValue(undefined),
    },
  };

  const mockPubSub = {
    publishNotificationPing: vi.fn().mockResolvedValue(undefined),
  };

  // The ping is fire-and-forget; let its promise chain settle before asserting on it.
  const flushPing = () => new Promise((resolve) => setImmediate(resolve));

  beforeEach(async () => {
    vi.clearAllMocks();
    mockContext.identity = { authType: AuthType.Session };
    mockContext.userId = USER_ID;
    mockPrisma.notification.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.notificationPreference.findMany.mockResolvedValue([]);
    mockPrisma.organization.findUnique.mockResolvedValue(null);
    mockPubSub.publishNotificationPing.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationService,
        { provide: PrismaClient, useValue: mockPrisma },
        { provide: ContextService, useValue: mockContext },
        { provide: EmailService, useValue: mockEmail },
        { provide: RedisPubSubService, useValue: mockPubSub },
      ],
    }).compile();

    service = module.get(NotificationService);
  });

  it('inserts an in-app row and sends email on publish', async () => {
    mockPrisma.notification.create.mockResolvedValue({ id: 'n1' });
    mockPrisma.user.findUnique.mockResolvedValue({ email: 'user@example.com', kind: UserKind.Human });
    mockPrisma.organization.findUnique.mockResolvedValue({ name: 'Acme Corp', deletedAt: null });

    await service.publish({
      type: 'provision.approval.requested',
      idempotencyKey: 'provision-approval-requested:job-1',
      userIds: [USER_ID],
      organizationId: 'org-1',
      title: 'Title',
      body: 'Body',
      href: '/plugins/operator-hub/provision-approvals',
      channels: { inApp: true, email: true },
    });

    expect(mockPrisma.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: USER_ID,
        idempotencyKey: 'provision-approval-requested:job-1',
        type: 'provision.approval.requested',
        visible: true,
      }),
    });
    expect(mockEmail.send.inAppNotification).toHaveBeenCalledWith({
      email: 'user@example.com',
      title: 'Title',
      body: 'Body',
      type: 'provision.approval.requested',
      organizationName: 'Acme Corp',
      href: '/plugins/operator-hub/provision-approvals',
    });
    expect(mockPrisma.notification.updateMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.notification.updateMany).toHaveBeenCalledWith({
      where: { id: 'n1', emailSentAt: null },
      data: { emailSentAt: expect.any(Date) },
    });
    expect(mockPrisma.notification.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      mockEmail.send.inAppNotification.mock.invocationCallOrder[0],
    );
  });

  it('drops the previous inbox row when a newer event shares the thread', async () => {
    const createdAt = new Date('2026-11-27T16:00:00.000Z');
    mockPrisma.notification.create.mockResolvedValue({ id: 'n2', createdAt });
    mockPrisma.user.findUnique.mockResolvedValue({ email: 'user@example.com', kind: UserKind.Human });

    await service.publish({
      type: 'provision.completed',
      idempotencyKey: 'provision-completed:job-1',
      threadKey: 'provision:dep-1',
      userIds: [USER_ID],
      title: 'Provisioning complete',
      body: 'Done',
      channels: { inApp: true, email: true },
    });
    await flushPing();

    const olderHeads = {
      userId: USER_ID,
      threadKey: 'provision:dep-1',
      inboxHead: true,
      visible: true,
      OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: 'n2' } }],
    };
    expect(mockPrisma.notification.updateMany).toHaveBeenNthCalledWith(1, {
      where: { ...olderHeads, readAt: null },
      data: { inboxHead: false, readAt: expect.any(Date) },
    });
    // Already-read heads leave the inbox without their readAt being stamped again.
    expect(mockPrisma.notification.updateMany).toHaveBeenNthCalledWith(2, {
      where: { ...olderHeads, readAt: { not: null } },
      data: { inboxHead: false },
    });
    expect(mockPubSub.publishNotificationPing).toHaveBeenCalledExactlyOnceWith(USER_ID);
  });

  it('does not supersede anything when the publish has no thread key', async () => {
    mockPrisma.notification.create.mockResolvedValue({ id: 'n1', createdAt: new Date() });

    await service.publish({
      type: 'provision.completed',
      idempotencyKey: 'provision-completed:job-1',
      userIds: [USER_ID],
      title: 'Provisioning complete',
      body: 'Done',
      channels: { inApp: true, email: false },
    });

    expect(mockPrisma.notification.updateMany).not.toHaveBeenCalled();
  });

  describe('unread badge ping', () => {
    const inAppPublish = {
      type: 'provision.completed',
      idempotencyKey: 'provision-completed:job-1',
      userIds: [USER_ID],
      title: 'Provisioning complete',
      body: 'Done',
      channels: { inApp: true, email: false },
    };

    it('pings the recipient after an in-app publish', async () => {
      mockPrisma.notification.create.mockResolvedValue({ id: 'n1', createdAt: new Date() });

      await service.publish(inAppPublish);
      await flushPing();

      expect(mockPubSub.publishNotificationPing).toHaveBeenCalledExactlyOnceWith(USER_ID);
    });

    it('does not ping on a duplicate publish', async () => {
      mockPrisma.notification.create.mockRejectedValue(knownRequestError('P2002'));

      await service.publish(inAppPublish);
      await flushPing();

      expect(mockPubSub.publishNotificationPing).not.toHaveBeenCalled();
    });

    it('does not ping when the recipient turned in-app off', async () => {
      mockPrisma.notificationPreference.findMany.mockResolvedValue([{ userId: USER_ID, inApp: false, email: true }]);
      mockPrisma.notification.create.mockResolvedValue({ id: 'n1', createdAt: new Date() });
      mockPrisma.user.findUnique.mockResolvedValue({ email: 'user@example.com', kind: UserKind.Human });

      await service.publish({ ...inAppPublish, channels: { inApp: true, email: true } });
      await flushPing();

      expect(mockPrisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ visible: false }),
      });
      expect(mockPubSub.publishNotificationPing).not.toHaveBeenCalled();
    });

    it('pings after marking an unread row read', async () => {
      mockPrisma.notification.findUnique.mockResolvedValue({ id: 'n1', userId: USER_ID, readAt: null, visible: true });
      mockPrisma.notification.update.mockResolvedValue({ id: 'n1', userId: USER_ID, readAt: new Date() });

      await service.markRead('n1');
      await flushPing();

      expect(mockPubSub.publishNotificationPing).toHaveBeenCalledExactlyOnceWith(USER_ID);
    });

    it('does not ping when the row was already read', async () => {
      mockPrisma.notification.findUnique.mockResolvedValue({
        id: 'n1',
        userId: USER_ID,
        readAt: new Date('2026-11-01T00:00:00.000Z'),
        visible: true,
      });

      await service.markRead('n1');
      await flushPing();

      expect(mockPubSub.publishNotificationPing).not.toHaveBeenCalled();
    });

    it('pings after mark-all-read changes rows', async () => {
      mockPrisma.notification.updateMany.mockResolvedValue({ count: 3 });

      await service.markAllRead({});
      await flushPing();

      expect(mockPubSub.publishNotificationPing).toHaveBeenCalledExactlyOnceWith(USER_ID);
    });

    it('does not ping when mark-all-read changes nothing', async () => {
      mockPrisma.notification.updateMany.mockResolvedValue({ count: 0 });

      await service.markAllRead({});
      await flushPing();

      expect(mockPubSub.publishNotificationPing).not.toHaveBeenCalled();
    });

    it('logs and swallows a failed ping', async () => {
      const warn = vi.spyOn(service['logger'], 'warn').mockImplementation(() => undefined);
      mockPubSub.publishNotificationPing.mockRejectedValue(new Error('redis down'));
      mockPrisma.notification.create.mockResolvedValue({ id: 'n1', createdAt: new Date() });

      await expect(service.publish(inAppPublish)).resolves.toBeUndefined();
      await flushPing();

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Failed to publish notification ping'));
    });
  });

  it('sends nothing when another publish already claimed the email', async () => {
    mockPrisma.notification.create.mockResolvedValue({ id: 'n1' });
    mockPrisma.notification.updateMany.mockResolvedValueOnce({ count: 0 });

    await service.publish({
      type: 'provision.approval.requested',
      idempotencyKey: 'provision-approval-requested:job-1',
      userIds: [USER_ID],
      title: 'Title',
      body: 'Body',
      channels: { inApp: true, email: true },
    });

    expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
    expect(mockEmail.send.inAppNotification).not.toHaveBeenCalled();
    expect(mockPrisma.notification.updateMany).toHaveBeenCalledTimes(1);
  });

  it('logs a stuck claim when releasing it after a failed send also fails', async () => {
    const logError = vi.spyOn(service['logger'], 'error').mockImplementation(() => undefined);
    mockPrisma.notification.create.mockResolvedValue({ id: 'n1' });
    mockPrisma.user.findUnique.mockResolvedValue({ email: 'user@example.com', kind: UserKind.Human });
    mockEmail.send.inAppNotification.mockRejectedValueOnce(new Error('smtp down'));
    mockPrisma.notification.updateMany.mockResolvedValueOnce({ count: 1 }).mockRejectedValueOnce(new Error('db down'));

    await expect(
      service.publish({
        type: 'provision.approval.requested',
        idempotencyKey: 'provision-approval-requested:job-1',
        userIds: [USER_ID],
        title: 'Title',
        body: 'Body',
        channels: { inApp: true, email: true },
      }),
    ).resolves.toBeUndefined();

    expect(logError).toHaveBeenCalledWith(expect.stringContaining('stays claimed'));
  });

  it('keeps the in-app row but sends no email to a service user', async () => {
    mockPrisma.notification.create.mockResolvedValue({ id: 'n1' });
    mockPrisma.user.findUnique.mockResolvedValue({ email: 'service+1@service-users.invalid', kind: UserKind.Service });

    await service.publish({
      type: 'provision.completed',
      idempotencyKey: 'provision-completed:job-1',
      userIds: [USER_ID],
      organizationId: 'org-1',
      title: 'Title',
      body: 'Body',
      href: '/deployments',
      channels: { inApp: true, email: true },
    });

    expect(mockPrisma.notification.create).toHaveBeenCalled();
    expect(mockEmail.send.inAppNotification).not.toHaveBeenCalled();
  });

  it('skips a second email when the idempotency key already exists and the email went out', async () => {
    mockPrisma.notification.create.mockRejectedValue(knownRequestError('P2002'));
    mockPrisma.notification.findUnique.mockResolvedValue({
      id: 'n1',
      emailSentAt: new Date('2026-11-25T12:00:00.000Z'),
    });

    await service.publish({
      type: 'provision.approval.requested',
      idempotencyKey: 'provision-approval-requested:job-1',
      userIds: [USER_ID],
      title: 'Title',
      body: 'Body',
      channels: { inApp: true, email: true },
    });

    expect(mockPrisma.notification.findUnique).toHaveBeenCalledWith({
      where: { userId_idempotencyKey: { userId: USER_ID, idempotencyKey: 'provision-approval-requested:job-1' } },
      select: { id: true, emailSentAt: true },
    });
    expect(mockEmail.send.inAppNotification).not.toHaveBeenCalled();
  });

  it('rejects email-only publish without inApp', async () => {
    await expect(
      service.publish({
        type: 'provision.approval.requested',
        idempotencyKey: 'provision-approval-requested:job-1',
        userIds: [USER_ID],
        title: 'Title',
        body: 'Body',
        channels: { inApp: false, email: true },
      }),
    ).rejects.toThrow('email channel requires inApp: true for idempotency');
    expect(mockPrisma.notification.create).not.toHaveBeenCalled();
    expect(mockEmail.send.inAppNotification).not.toHaveBeenCalled();
  });

  it('does not throw when email sending fails', async () => {
    mockPrisma.notification.create.mockResolvedValue({ id: 'n1' });
    mockPrisma.user.findUnique.mockResolvedValue({ email: 'user@example.com', kind: UserKind.Human });
    mockEmail.send.inAppNotification.mockRejectedValue(new Error('smtp down'));

    await expect(
      service.publish({
        type: 'provision.approval.requested',
        idempotencyKey: 'provision-approval-requested:job-1',
        userIds: [USER_ID],
        title: 'Title',
        body: 'Body',
        channels: { inApp: true, email: true },
      }),
    ).resolves.toBeUndefined();
    const [[claim], [release]] = mockPrisma.notification.updateMany.mock.calls as [
      [{ data: { emailSentAt: Date } }],
      [unknown],
    ];
    expect(release).toEqual({
      where: { id: 'n1', emailSentAt: claim.data.emailSentAt },
      data: { emailSentAt: null },
    });
  });

  it('forbids API-key auth from listing notifications', async () => {
    mockContext.identity = { authType: AuthType.ApiKey };

    await expect(service.list({ page: 1 })).rejects.toBeInstanceOf(ForbiddenException);
    expect(mockPrisma.notification.findMany).not.toHaveBeenCalled();
  });

  it('lists one newest-first page of inbox heads for the session user through paginateQuery', async () => {
    mockPrisma.notification.findMany.mockResolvedValue([{ id: 'n1' }]);
    mockPrisma.notification.count.mockResolvedValue(1);

    const result = await service.list({ page: 1 });

    expect(result).toEqual({ data: [{ id: 'n1' }], meta: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 } });
    expect(mockPrisma.notification.findMany).toHaveBeenCalledWith({
      where: { userId: USER_ID, visible: true, inboxHead: true },
      select: expect.any(Object),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 0,
      take: 20,
    });
    expect(mockPrisma.notification.count).toHaveBeenCalledWith({
      where: { userId: USER_ID, visible: true, inboxHead: true },
    });
  });

  it('offsets later pages and reports how many pages remain', async () => {
    mockPrisma.notification.findMany.mockResolvedValue([{ id: 'n6' }]);
    mockPrisma.notification.count.mockResolvedValue(11);

    const result = await service.list({ page: 3, pageSize: 5 });

    expect(result.meta).toEqual({ page: 3, pageSize: 5, totalItems: 11, totalPages: 3 });
    expect(mockPrisma.notification.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 10, take: 5 }));
  });

  it('keeps the unique id tie-breaker after a caller sort on createdAt', async () => {
    mockPrisma.notification.findMany.mockResolvedValue([]);
    mockPrisma.notification.count.mockResolvedValue(0);

    await service.list({ page: 1, sort: 'createdAt:asc' });

    expect(mockPrisma.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ createdAt: 'asc' }, { id: 'desc' }] }),
    );
  });

  it('searches title and body inside the session user scope', async () => {
    mockPrisma.notification.findMany.mockResolvedValue([]);
    mockPrisma.notification.count.mockResolvedValue(0);

    await service.list({ page: 1, search: 'provision' });

    const [{ where }] = mockPrisma.notification.findMany.mock.calls[0] as [{ where: Record<string, unknown> }];
    expect(where).toMatchObject({ userId: USER_ID, visible: true, inboxHead: true });
    expect(JSON.stringify(where.AND)).toContain('"title"');
    expect(JSON.stringify(where.AND)).toContain('"body"');
  });

  it('selects exactly the NotificationSchema fields, so visible and emailSentAt stay server-side', async () => {
    mockPrisma.notification.findMany.mockResolvedValue([]);
    mockPrisma.notification.count.mockResolvedValue(0);

    await service.list({ page: 1 });

    const [{ select }] = mockPrisma.notification.findMany.mock.calls[0] as [{ select: Record<string, boolean> }];
    expect(Object.keys(select).sort()).toEqual(Object.keys(NotificationSchema.shape).sort());
  });

  it('lists org-scoped and unscoped rows when listing by organization', async () => {
    mockPrisma.notification.findMany.mockResolvedValue([{ id: 'n-unscoped', organizationId: null }]);
    mockPrisma.notification.count.mockResolvedValue(1);

    const result = await service.list({ page: 1, organizationId: 'org-B' });

    expect(result.data).toEqual([{ id: 'n-unscoped', organizationId: null }]);
    expect(mockPrisma.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: USER_ID,
          visible: true,
          inboxHead: true,
          OR: [{ organizationId: 'org-B' }, { organizationId: null }],
        },
      }),
    );
  });

  it('returns unread count for the session user', async () => {
    mockPrisma.notification.count.mockResolvedValue(3);

    const result = await service.unreadCount({});

    expect(result).toEqual({ count: 3 });
    expect(mockPrisma.notification.count).toHaveBeenCalledWith({
      where: { userId: USER_ID, visible: true, inboxHead: true, readAt: null },
    });
  });

  it('returns unread count with org-scoped OR filter', async () => {
    mockPrisma.notification.count.mockResolvedValue(2);

    await service.unreadCount({ organizationId: 'org-1' });

    expect(mockPrisma.notification.count).toHaveBeenCalledWith({
      where: {
        userId: USER_ID,
        visible: true,
        inboxHead: true,
        OR: [{ organizationId: 'org-1' }, { organizationId: null }],
        readAt: null,
      },
    });
  });

  it('forbids API-key auth from unread count', async () => {
    mockContext.identity = { authType: AuthType.ApiKey };

    await expect(service.unreadCount({})).rejects.toBeInstanceOf(ForbiddenException);
    expect(mockPrisma.notification.count).not.toHaveBeenCalled();
  });

  it('marks all unread notifications read for the session user', async () => {
    mockPrisma.notification.updateMany.mockResolvedValue({ count: 4 });

    const result = await service.markAllRead({});

    expect(result).toEqual({ count: 4 });
    expect(mockPrisma.notification.updateMany).toHaveBeenCalledWith({
      where: { userId: USER_ID, visible: true, inboxHead: true, readAt: null },
      data: { readAt: expect.any(Date) },
    });
  });

  it('marks all read with org-scoped OR filter', async () => {
    mockPrisma.notification.updateMany.mockResolvedValue({ count: 1 });

    await service.markAllRead({ organizationId: 'org-1' });

    expect(mockPrisma.notification.updateMany).toHaveBeenCalledWith({
      where: {
        userId: USER_ID,
        visible: true,
        inboxHead: true,
        OR: [{ organizationId: 'org-1' }, { organizationId: null }],
        readAt: null,
      },
      data: { readAt: expect.any(Date) },
    });
  });

  it('forbids API-key auth from marking all read', async () => {
    mockContext.identity = { authType: AuthType.ApiKey };

    await expect(service.markAllRead({})).rejects.toBeInstanceOf(ForbiddenException);
    expect(mockPrisma.notification.updateMany).not.toHaveBeenCalled();
  });

  it('returns 404 when marking another user notification read', async () => {
    mockPrisma.notification.findUnique.mockResolvedValue({
      id: 'n1',
      userId: OTHER_USER_ID,
      readAt: null,
    });

    await expect(service.markRead('n1')).rejects.toBeInstanceOf(NotFoundException);
    expect(mockPrisma.notification.update).not.toHaveBeenCalled();
  });

  it('returns existing row when marking an already-read notification', async () => {
    const existing = { id: 'n1', userId: USER_ID, readAt: new Date('2024-01-01T00:00:00.000Z') };
    mockPrisma.notification.findUnique.mockResolvedValue(existing);

    const result = await service.markRead('n1');

    expect(result).toEqual(existing);
    expect(mockPrisma.notification.update).not.toHaveBeenCalled();
  });

  it('marks an unread notification as read', async () => {
    const existing = { id: 'n1', userId: USER_ID, readAt: null };
    const updated = { ...existing, readAt: new Date('2024-06-01T00:00:00.000Z') };
    mockPrisma.notification.findUnique.mockResolvedValue(existing);
    mockPrisma.notification.update.mockResolvedValue(updated);

    const result = await service.markRead('n1');

    expect(result).toEqual(updated);
    expect(mockPrisma.notification.update).toHaveBeenCalledWith({
      where: { id: 'n1' },
      data: { readAt: expect.any(Date) },
      select: expect.objectContaining({ id: true, readAt: true }),
    });
    expect(mockPrisma.notification.findUnique).toHaveBeenCalledWith({
      where: { id: 'n1' },
      select: expect.objectContaining({ userId: true, visible: true }),
    });
  });

  it('returns 404 when marking a hidden notification read', async () => {
    mockPrisma.notification.findUnique.mockResolvedValue({
      id: 'n1',
      userId: USER_ID,
      visible: false,
      readAt: null,
    });

    await expect(service.markRead('n1')).rejects.toBeInstanceOf(NotFoundException);
    expect(mockPrisma.notification.update).not.toHaveBeenCalled();
  });

  it('skips a recipient who turned both channels off and still delivers the other', async () => {
    mockPrisma.notificationPreference.findMany.mockResolvedValue([{ userId: USER_ID, inApp: false, email: false }]);
    mockPrisma.notification.create.mockResolvedValue({ id: 'n1' });
    mockPrisma.user.findUnique.mockResolvedValue({ email: 'other@example.com', kind: UserKind.Human });

    await service.publish({
      type: 'provision.completed',
      idempotencyKey: 'provision-completed:job-1',
      userIds: [USER_ID, OTHER_USER_ID],
      organizationId: 'org-1',
      title: 'Title',
      body: 'Body',
      href: '/deployments/dep-1',
      channels: { inApp: true, email: true },
    });

    expect(mockPrisma.notificationPreference.findMany).toHaveBeenCalledWith({
      where: { userId: { in: [USER_ID, OTHER_USER_ID] } },
      select: { userId: true, inApp: true, email: true },
    });
    expect(mockPrisma.notification.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: OTHER_USER_ID, visible: true }),
    });
    expect(mockEmail.send.inAppNotification).toHaveBeenCalledTimes(1);
    expect(mockEmail.send.inAppNotification).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'other@example.com' }),
    );
  });

  it('keeps the in-app row and skips email when email is off', async () => {
    mockPrisma.notificationPreference.findMany.mockResolvedValue([{ userId: USER_ID, inApp: true, email: false }]);
    mockPrisma.notification.create.mockResolvedValue({ id: 'n1' });

    await service.publish({
      type: 'provision.completed',
      idempotencyKey: 'provision-completed:job-1',
      userIds: [USER_ID],
      title: 'Title',
      body: 'Body',
      channels: { inApp: true, email: true },
    });

    expect(mockPrisma.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: USER_ID, visible: true }),
    });
    expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
    expect(mockEmail.send.inAppNotification).not.toHaveBeenCalled();
  });

  it('records a hidden row and sends email when in-app is off', async () => {
    mockPrisma.notificationPreference.findMany.mockResolvedValue([{ userId: USER_ID, inApp: false, email: true }]);
    mockPrisma.notification.create.mockResolvedValue({ id: 'n1' });
    mockPrisma.user.findUnique.mockResolvedValue({ email: 'user@example.com', kind: UserKind.Human });

    await service.publish({
      type: 'provision.completed',
      idempotencyKey: 'provision-completed:job-1',
      userIds: [USER_ID],
      title: 'Title',
      body: 'Body',
      channels: { inApp: true, email: true },
    });

    expect(mockPrisma.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: USER_ID, visible: false }),
    });
    expect(mockEmail.send.inAppNotification).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'user@example.com' }),
    );
  });

  it('does not email again when the hidden row already exists and its email went out', async () => {
    mockPrisma.notificationPreference.findMany.mockResolvedValue([{ userId: USER_ID, inApp: false, email: true }]);
    mockPrisma.notification.create.mockRejectedValue(knownRequestError('P2002'));
    mockPrisma.notification.findUnique.mockResolvedValue({
      id: 'n1',
      emailSentAt: new Date('2026-11-25T12:00:00.000Z'),
    });

    await service.publish({
      type: 'provision.completed',
      idempotencyKey: 'provision-completed:job-1',
      userIds: [USER_ID],
      title: 'Title',
      body: 'Body',
      channels: { inApp: true, email: true },
    });

    expect(mockEmail.send.inAppNotification).not.toHaveBeenCalled();
    expect(mockPrisma.notification.updateMany).not.toHaveBeenCalled();
  });

  it('retries the email for an email-only recipient when the first send failed', async () => {
    const input = {
      type: 'provision.completed',
      idempotencyKey: 'provision-completed:job-1',
      userIds: [USER_ID],
      title: 'Title',
      body: 'Body',
      channels: { inApp: true, email: true },
    };
    mockPrisma.notificationPreference.findMany.mockResolvedValue([{ userId: USER_ID, inApp: false, email: true }]);
    mockPrisma.user.findUnique.mockResolvedValue({ email: 'user@example.com', kind: UserKind.Human });

    // First publish: the hidden row is created and claimed, the send fails, and the claim is released.
    mockPrisma.notification.create.mockResolvedValueOnce({ id: 'n1' });
    mockEmail.send.inAppNotification.mockRejectedValueOnce(new Error('smtp down'));
    await expect(service.publish(input)).resolves.toBeUndefined();
    expect(mockPrisma.notification.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 'n1', emailSentAt: expect.any(Date) },
      data: { emailSentAt: null },
    });

    // Retry: the row already exists with emailSentAt null, so it is claimed again and the email is sent.
    mockPrisma.notification.create.mockRejectedValueOnce(knownRequestError('P2002'));
    mockPrisma.notification.findUnique.mockResolvedValueOnce({ id: 'n1', emailSentAt: null });
    mockEmail.send.inAppNotification.mockResolvedValueOnce(undefined);
    await service.publish(input);

    expect(mockEmail.send.inAppNotification).toHaveBeenCalledTimes(2);
    expect(mockPrisma.notification.updateMany).toHaveBeenCalledTimes(3);
    expect(mockPrisma.notification.updateMany).toHaveBeenNthCalledWith(3, {
      where: { id: 'n1', emailSentAt: null },
      data: { emailSentAt: expect.any(Date) },
    });
  });

  it('does not look up the existing row on a duplicate when email is off', async () => {
    mockPrisma.notificationPreference.findMany.mockResolvedValue([{ userId: USER_ID, inApp: true, email: false }]);
    mockPrisma.notification.create.mockRejectedValue(knownRequestError('P2002'));

    await service.publish({
      type: 'provision.completed',
      idempotencyKey: 'provision-completed:job-1',
      userIds: [USER_ID],
      title: 'Title',
      body: 'Body',
      channels: { inApp: true, email: true },
    });

    expect(mockPrisma.notification.findUnique).not.toHaveBeenCalled();
    expect(mockEmail.send.inAppNotification).not.toHaveBeenCalled();
  });

  it('returns both channels on when the user has no preference row', async () => {
    mockPrisma.notificationPreference.findUnique.mockResolvedValue(null);

    await expect(service.getPreferences()).resolves.toEqual({ inApp: true, email: true });
  });

  it('returns the saved preference', async () => {
    mockPrisma.notificationPreference.findUnique.mockResolvedValue({ inApp: false, email: true });

    await expect(service.getPreferences()).resolves.toEqual({ inApp: false, email: true });
  });

  it('upserts the preference for the session user', async () => {
    mockPrisma.notificationPreference.upsert.mockResolvedValue({ inApp: false, email: false });

    await expect(service.updatePreferences({ inApp: false, email: false })).resolves.toEqual({
      inApp: false,
      email: false,
    });
    expect(mockPrisma.notificationPreference.upsert).toHaveBeenCalledWith({
      where: { userId: USER_ID },
      create: { userId: USER_ID, inApp: false, email: false },
      update: { inApp: false, email: false },
      select: { inApp: true, email: true },
    });
  });

  it('looks up the organization name once across multiple recipients and omits deleted orgs', async () => {
    mockPrisma.notification.create.mockResolvedValueOnce({ id: 'n1' }).mockResolvedValueOnce({ id: 'n2' });
    mockPrisma.user.findUnique
      .mockResolvedValueOnce({ email: 'one@example.com', kind: UserKind.Human })
      .mockResolvedValueOnce({ email: 'two@example.com', kind: UserKind.Human });
    mockPrisma.organization.findUnique.mockResolvedValue({ name: 'Acme Corp', deletedAt: null });

    await service.publish({
      type: 'deployment.interruption.scheduled',
      idempotencyKey: 'interruption:dep-1',
      userIds: [USER_ID, OTHER_USER_ID],
      organizationId: 'org-1',
      title: 'Interruption notice',
      body: 'Scheduled soon',
      channels: { inApp: true, email: true },
    });

    expect(mockPrisma.organization.findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'org-1' },
      select: { name: true, deletedAt: true },
    });
    expect(mockEmail.send.inAppNotification).toHaveBeenCalledTimes(2);
    expect(mockEmail.send.inAppNotification).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ email: 'two@example.com', organizationName: 'Acme Corp' }),
    );
  });

  it('forbids API-key auth from reading or updating preferences', async () => {
    mockContext.identity = { authType: AuthType.ApiKey };

    await expect(service.getPreferences()).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.updatePreferences({ inApp: false, email: true })).rejects.toBeInstanceOf(ForbiddenException);
    expect(mockPrisma.notificationPreference.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.notificationPreference.upsert).not.toHaveBeenCalled();
  });
});
