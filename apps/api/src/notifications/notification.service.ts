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
import { AuthType } from 'src/auth/identity-context';
import { ContextService } from 'src/common/context/context.service';
import { getErrorMessage } from 'src/common/error-utils';
import { EmailService } from 'src/email/email.service';
import { PrismaClient } from 'src/prisma/prisma.client';

const DEFAULT_LIST_LIMIT = 20;
const MAX_LIST_LIMIT = 50;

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
  ) {}

  async publish(input: PluginNotificationPublishInput): Promise<void> {
    const userIds = [...new Set(input.userIds.filter(Boolean))];
    if (userIds.length === 0) return;
    if (!input.channels.inApp && !input.channels.email) return;
    if (!input.channels.inApp && input.channels.email) {
      throw new Error('email channel requires inApp: true for idempotency');
    }

    const preferences = await this.preferencesFor(userIds);
    for (const userId of userIds) {
      const saved = preferences.get(userId) ?? DEFAULT_NOTIFICATION_PREFERENCES;
      const deliverInApp = input.channels.inApp && saved.inApp;
      const deliverEmail = input.channels.email && saved.email;
      if (!deliverInApp && !deliverEmail) continue;

      const createdId = await this.tryCreate(userId, input, deliverInApp);
      if (!deliverEmail) continue;
      // A duplicate publish re-attempts the email only while the first send has not succeeded.
      const pendingId = createdId ?? (await this.unsentEmailNotificationId(userId, input.idempotencyKey));
      if (pendingId) {
        await this.sendEmailBestEffort(pendingId, userId, input);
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

  async list(query: ListNotificationsQuery): Promise<Notification[]> {
    const userId = this.requireSessionUserId();
    const limit = Math.min(query.limit ?? DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT);
    return this.prisma.notification.findMany({
      where: this.scopedWhere(userId, query.organizationId),
      orderBy: { createdAt: 'desc' },
      take: limit,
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
    return this.prisma.notification.update({
      where: { id },
      data: { readAt: new Date() },
      select: NOTIFICATION_SELECT,
    });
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
    return { count: result.count };
  }

  private scopedWhere(userId: string, organizationId: string | undefined) {
    if (!organizationId) {
      return { userId, visible: true };
    }
    return {
      userId,
      visible: true,
      OR: [{ organizationId }, { organizationId: null }],
    };
  }

  private async preferencesFor(userIds: string[]) {
    const rows = await this.prisma.notificationPreference.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, inApp: true, email: true },
    });
    return new Map(rows.map((row) => [row.userId, { inApp: row.inApp, email: row.email }]));
  }

  private requireSessionUserId(): string {
    if (this.contextService.identity?.authType !== AuthType.Session) {
      throw new ForbiddenException('Notifications require an interactive session');
    }
    return this.contextService.userId;
  }

  /** Returns the new row's id, or null when (userId, idempotencyKey) already exists. */
  private async tryCreate(
    userId: string,
    input: PluginNotificationPublishInput,
    visible: boolean,
  ): Promise<string | null> {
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
        },
      });
      return row.id;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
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
      await this.email.send.inAppNotification({
        email: user.email,
        title: input.title,
        body: input.body,
        href: input.href,
      });
    } catch (error) {
      this.logger.warn(`Failed to send notification email ${notificationId}: ${getErrorMessage(error)}`);
      await this.releaseEmailClaim(notificationId, claimedAt);
    }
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
