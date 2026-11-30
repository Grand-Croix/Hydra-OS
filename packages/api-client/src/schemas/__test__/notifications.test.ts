import { describe, expect, it } from 'vitest';
import { ListNotificationsQuerySchema, NotificationListSchema, NotificationSchema } from '../notifications';

const BASE = {
  id: 'notif-1',
  userId: 'user-1',
  organizationId: null,
  type: 'provision.approval.requested',
  idempotencyKey: 'key-1',
  title: 'Approval needed',
  body: 'Please review',
  href: null,
  readAt: null,
  createdAt: '2024-01-01T00:00:00.000Z',
};

describe('NotificationSchema', () => {
  it('coerces ISO strings to Dates', () => {
    const result = NotificationSchema.parse(BASE);
    expect(result.createdAt).toBeInstanceOf(Date);
  });

  it('accepts a null readAt', () => {
    expect(NotificationSchema.parse(BASE).readAt).toBeNull();
  });

  it('coerces a non-null readAt string', () => {
    const result = NotificationSchema.parse({ ...BASE, readAt: '2024-06-01T00:00:00.000Z' });
    expect(result.readAt).toBeInstanceOf(Date);
  });
});

describe('NotificationListSchema', () => {
  const meta = { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 };

  it('parses the shared paginated envelope', () => {
    const result = NotificationListSchema.parse({ data: [BASE], meta });
    expect(result.data[0].createdAt).toBeInstanceOf(Date);
    expect(result.meta).toEqual(meta);
  });

  it('parses an empty page', () => {
    expect(NotificationListSchema.parse({ data: [], meta: { ...meta, totalItems: 0, totalPages: 0 } }).data).toEqual(
      [],
    );
  });

  it('rejects the old bare array', () => {
    expect(NotificationListSchema.safeParse([BASE]).success).toBe(false);
  });

  it('rejects an envelope without meta', () => {
    expect(NotificationListSchema.safeParse({ data: [BASE] }).success).toBe(false);
  });
});

describe('ListNotificationsQuerySchema', () => {
  it('defaults to the first page', () => {
    expect(ListNotificationsQuerySchema.parse({}).page).toBe(1);
  });

  it('coerces page and pageSize from the query string', () => {
    expect(ListNotificationsQuerySchema.parse({ page: '2', pageSize: '20' })).toMatchObject({ page: 2, pageSize: 20 });
  });

  it('rejects page 0 and a pageSize over 100', () => {
    expect(ListNotificationsQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(ListNotificationsQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
  });

  it('keeps the organization filter', () => {
    expect(ListNotificationsQuerySchema.parse({ organizationId: 'org-1' }).organizationId).toBe('org-1');
  });

  it('drops the removed limit and cursor params', () => {
    const parsed = ListNotificationsQuerySchema.parse({ limit: '5', cursor: 'n1' });
    expect(parsed).not.toHaveProperty('limit');
    expect(parsed).not.toHaveProperty('cursor');
  });
});
