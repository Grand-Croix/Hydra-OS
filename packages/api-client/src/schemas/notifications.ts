import { z } from 'zod';
import { createPaginatedResponseSchema, PaginationQuerySchema, type PaginatedResponse } from './pagination';

/** Server-sent event stream that pings the session user when their inbox changes. Unversioned, like
 *  /api/events/devices: it is a transport endpoint outside the ts-rest contract. */
export const NOTIFICATION_EVENTS_PATH = '/api/events/notifications';

export const NotificationSchema = z.object({
  id: z.string().describe('Unique identifier for the notification'),
  userId: z.string().describe('ID of the recipient user'),
  organizationId: z
    .string()
    .nullable()
    .describe('Optional organization scope; null means the notification is not org-scoped'),
  type: z.string().describe('Stable event type string (e.g. provision.approval.requested)'),
  idempotencyKey: z.string().describe('Per-user dedupe key for this notification'),
  title: z.string().describe('Short notification title shown in the inbox'),
  body: z.string().describe('Notification body text'),
  href: z.string().nullable().describe('Optional in-app path to open when the notification is clicked'),
  readAt: z.coerce.date().nullable().describe('When the notification was marked read, or null if unread'),
  createdAt: z.coerce.date().describe('When the notification was created'),
});

export type Notification = z.infer<typeof NotificationSchema>;

/** One page of inbox rows, newest first. A thread of events for one server action contributes its latest row only. */
export const NotificationListSchema = createPaginatedResponseSchema(NotificationSchema);

export type NotificationList = PaginatedResponse<Notification>;

export const ListNotificationsQuerySchema = PaginationQuerySchema.extend({
  organizationId: z
    .string()
    .optional()
    .describe('When set, return rows for this organization or with a null organizationId'),
});

export type ListNotificationsQuery = z.infer<typeof ListNotificationsQuerySchema>;

export const NotificationUnreadCountQuerySchema = z.object({
  organizationId: z
    .string()
    .optional()
    .describe('When set, count rows for this organization or with a null organizationId'),
});

export type NotificationUnreadCountQuery = z.infer<typeof NotificationUnreadCountQuerySchema>;

export const NotificationUnreadCountSchema = z.object({
  count: z.number().int().nonnegative().describe('Number of unread notifications for the current user'),
});

export type NotificationUnreadCount = z.infer<typeof NotificationUnreadCountSchema>;

export const NotificationIdParamsSchema = z.object({
  id: z.string().describe('Notification ID'),
});

export type NotificationIdParams = z.infer<typeof NotificationIdParamsSchema>;

export const MarkAllNotificationsReadQuerySchema = z.object({
  organizationId: z
    .string()
    .optional()
    .describe('When set, mark read only rows for this organization or with a null organizationId'),
});

export type MarkAllNotificationsReadQuery = z.infer<typeof MarkAllNotificationsReadQuerySchema>;

export const MarkAllNotificationsReadResponseSchema = z.object({
  count: z.number().int().nonnegative().describe('Number of notifications marked read'),
});

export type MarkAllNotificationsReadResponse = z.infer<typeof MarkAllNotificationsReadResponseSchema>;

export const NotificationPreferencesSchema = z.object({
  inApp: z.boolean().describe('Whether notifications appear in the bell'),
  email: z.boolean().describe('Whether those notifications are also emailed'),
});

export type NotificationPreferences = z.infer<typeof NotificationPreferencesSchema>;

/** What a user with no saved preference receives: every channel on. */
export const DEFAULT_NOTIFICATION_PREFERENCES: Readonly<NotificationPreferences> = Object.freeze({
  inApp: true,
  email: true,
});
