import type { PluginNotificationPublishInput } from '@hydrahost/plugin-sdk';
import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type ListNotificationsQuery,
  type MarkAllNotificationsReadQuery,
  type MarkAllNotificationsReadResponse,
  type Notification,
  type NotificationPreferences,
  type NotificationUnreadCount,
  type NotificationUnreadCountQuery,
} from '@repo/api-client';
import { Prisma, UserKind } from '@repo/database';
import { paginateQuery, type PaginatedResult } from '@repo/database/pagination';
import { isSessionIdentity } from 'src/auth/identity-context';
import { ContextService } from 'src/common/context/context.service';
import { getErrorMessage } from 'src/common/error-utils';
import { EmailService } from 'src/email/email.service';
import { RedisPubSubService } from 'src/events/redis-pubsub.service';
import { PrismaClient } from 'src/prisma/prisma.client';

import { notificationsPaginationConfig } from './notifications.pagination';

// ts-rest does not strip responses; project to NotificationSchema so visible and emailSentAt stay server-side.
const NOTIFICATION_SELECT = {
  id: true,
  userId: true,
  organizationId: true,
  type: true,
  idempotencyKey: true,
  title: true,
  body: true,
  href: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly contextService: ContextService,
    private readonly email: EmailService,
    private readonly redisPubSub: RedisPubSubService,
  ) {}

  async publish(input: PluginNotificationPublishInput): Promise<void> {
    const userIds = [...new Set(input.userIds.filter(Boolean))];
    if (userIds.length === 0) return;
    if (!input.channels.inApp && !input.channels.email) return;
    if (!input.channels.inApp && input.channels.email) {
      throw new Error('email channel requires inApp: true for idempotency');
    }

    const preferences = await this.preferencesFor(userIds);
    let organizationName: string | undefined;
    let organizationLoaded = false;
    const resolveOrganizationName = async (): Promise<string | undefined> => {
      if (!organizationLoaded) {
        organizationName = await this.organizationNameFor(input.organizationId);
        organizationLoaded = true;
      }
      return organizationName;
    };

    for (const userId of userIds) {
      const saved = preferences.get(userId) ?? DEFAULT_NOTIFICATION_PREFERENCES;
      const deliverInApp = input.channels.inApp && saved.inApp;
      const deliverEmail = input.channels.email && saved.email;
      if (!deliverInApp && !deliverEmail) continue;

      const created = await this.tryCreate(userId, input, deliverInApp);
      const createdId = created?.id ?? null;
      if (created && deliverInApp && input.threadKey) {
        await this.supersedeThread(userId, input.threadKey, created);
      }
      if (createdId && deliverInApp) this.ping(userId);
      if (!deliverEmail) continue;
      // A duplicate publish re-attempts the email only while the first send has not succeeded.
      const pendingId = createdId ?? (await this.unsentEmailNotificationId(userId, input.idempotencyKey));
      if (pendingId) {
        await this.sendEmailBestEffort(pendingId, userId, input, resolveOrganizationName);
      }
    }
  }

  async getPreferences(): Promise<NotificationPreferences> {
    const userId = this.requireSessionUserId();
    const row = await this.prisma.notificationPreference.findUnique({
      where: { userId },
      select: { inApp: true, email: true },
    });
    return row ?? { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }

  async updatePreferences(input: NotificationPreferences): Promise<NotificationPreferences> {
    const userId = this.requireSessionUserId();
    const row = await this.prisma.notificationPreference.upsert({
      where: { userId },
      create: { userId, inApp: input.inApp, email: input.email },
      update: { inApp: input.inApp, email: input.email },
      select: { inApp: true, email: true },
    });
    return row;
  }

  async list(query: ListNotificationsQuery): Promise<PaginatedResult<Notification>> {
    const userId = this.requireSessionUserId();
    const { organizationId, ...pagination } = query;
    return paginateQuery<Notification>(this.prisma.notification, pagination, notificationsPaginationConfig, {
      where: this.scopedWhere(userId, organizationId),
      select: NOTIFICATION_SELECT,
    });
  }

  async unreadCount(query: NotificationUnreadCountQuery): Promise<NotificationUnreadCount> {
    const userId = this.requireSessionUserId();
    const count = await this.prisma.notification.count({
      where: {
        ...this.scopedWhere(userId, query.organizationId),
        readAt: null,
      },
    });
    return { count };
  }

  async markRead(id: string): Promise<Notification> {
    const userId = this.requireSessionUserId();
    const found = await this.prisma.notification.findUnique({
      where: { id },
      select: { ...NOTIFICATION_SELECT, visible: true },
    });
    if (!found || found.userId !== userId || found.visible === false) {
      throw new NotFoundException('Notification not found');
    }
    const { visible: _visible, ...existing } = found;
    if (existing.readAt) return existing;
    const updated = await this.prisma.notification.update({
      where: { id },
      data: { readAt: new Date() },
      select: NOTIFICATION_SELECT,
    });
    this.ping(userId);
    return updated;
  }

  async markAllRead(query: MarkAllNotificationsReadQuery): Promise<MarkAllNotificationsReadResponse> {
    const userId = this.requireSessionUserId();
    const result = await this.prisma.notification.updateMany({
      where: {
        ...this.scopedWhere(userId, query.organizationId),
        readAt: null,
      },
      data: { readAt: new Date() },
    });
    if (result.count > 0) this.ping(userId);
    return { count: result.count };
  }

  private scopedWhere(userId: string, organizationId: string | undefined) {
    if (!organizationId) {
      return { userId, visible: true, inboxHead: true };
    }
    return {
      userId,
      visible: true,
      inboxHead: true,
      OR: [{ organizationId }, { organizationId: null }],
    };
  }

  // Older rows in the thread leave the inbox so the badge matches the one row the bell shows. Only rows strictly older
  // than the new head (in list order) are demoted, so concurrent publishes on one thread cannot demote each other.
  private async supersedeThread(
    userId: string,
    threadKey: string,
    head: { id: string; createdAt: Date },
  ): Promise<void> {
    const where = {
      userId,
      threadKey,
      inboxHead: true,
      visible: true,
      OR: [{ createdAt: { lt: head.createdAt } }, { createdAt: head.createdAt, id: { lt: head.id } }],
    };
    await this.prisma.notification.updateMany({
      where: { ...where, readAt: null },
      data: { inboxHead: false, readAt: new Date() },
    });
    await this.prisma.notification.updateMany({
      where: { ...where, readAt: { not: null } },
      data: { inboxHead: false },
    });
  }

  private ping(userId: string): void {
    void this.redisPubSub.publishNotificationPing(userId).catch((error: unknown) => {
      this.logger.warn(`Failed to publish notification ping: ${getErrorMessage(error)}`);
    });
  }

  private async preferencesFor(userIds: string[]) {
    const rows = await this.prisma.notificationPreference.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, inApp: true, email: true },
    });
    return new Map(rows.map((row) => [row.userId, { inApp: row.inApp, email: row.email }]));
  }

  private requireSessionUserId(): string {
    if (!isSessionIdentity(this.contextService.identity)) {
      throw new ForbiddenException('Notifications require an interactive session');
    }
    return this.contextService.userId;
  }

  /** Returns the new row's id and createdAt, or null when (userId, idempotencyKey) already exists. */
  private async tryCreate(
    userId: string,
    input: PluginNotificationPublishInput,
    visible: boolean,
  ): Promise<{ id: string; createdAt: Date } | null> {
    try {
      const row = await this.prisma.notification.create({
        data: {
          userId,
          organizationId: input.organizationId,
          type: input.type,
          idempotencyKey: input.idempotencyKey,
          title: input.title,
          body: input.body,
          href: input.href,
          visible,
          inboxHead: visible,
          ...(input.threadKey ? { threadKey: input.threadKey } : {}),
        },
      });
      return { id: row.id, createdAt: row.createdAt };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        this.logger.debug(`Skipped duplicate notification ${input.idempotencyKey} for user ${userId}`);
        return null;
      }
      throw error;
    }
  }

  private async unsentEmailNotificationId(userId: string, idempotencyKey: string): Promise<string | null> {
    const existing = await this.prisma.notification.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
      select: { id: true, emailSentAt: true },
    });
    return existing && existing.emailSentAt === null ? existing.id : null;
  }

  // Claim the row before sending so concurrent duplicate publishes send at most one email; a failed send releases it.
  private async sendEmailBestEffort(
    notificationId: string,
    userId: string,
    input: PluginNotificationPublishInput,
    resolveOrganizationName: () => Promise<string | undefined>,
  ): Promise<void> {
    const claimedAt = new Date();
    try {
      const claim = await this.prisma.notification.updateMany({
        where: { id: notificationId, emailSentAt: null },
        data: { emailSentAt: claimedAt },
      });
      if (claim.count !== 1) return;
    } catch (error) {
      this.logger.warn(`Failed to claim notification email ${notificationId}: ${getErrorMessage(error)}`);
      return;
    }

    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, kind: true },
      });
      if (!user?.email || user.kind !== UserKind.Human) return;
      const organizationName = await resolveOrganizationName();
      await this.email.send.inAppNotification({
        email: user.email,
        title: input.title,
        body: input.body,
        type: input.type,
        ...(organizationName ? { organizationName } : {}),
        href: input.href,
      });
    } catch (error) {
      this.logger.warn(`Failed to send notification email ${notificationId}: ${getErrorMessage(error)}`);
      await this.releaseEmailClaim(notificationId, claimedAt);
    }
  }

  private async organizationNameFor(organizationId: string | undefined): Promise<string | undefined> {
    if (!organizationId) return undefined;
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { name: true, deletedAt: true },
    });
    return organization && !organization.deletedAt ? organization.name : undefined;
  }

  private async releaseEmailClaim(notificationId: string, claimedAt: Date): Promise<void> {
    try {
      await this.prisma.notification.updateMany({
        where: { id: notificationId, emailSentAt: claimedAt },
        data: { emailSentAt: null },
      });
    } catch (error) {
      this.logger.error(
        `Failed to release notification email claim ${notificationId}; it stays claimed and will not be retried: ${getErrorMessage(error)}`,
      );
    }
  }
}
