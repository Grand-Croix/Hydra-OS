import { captureSql } from 'src/ipam/__test__/sql-capture';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { BATCH_SIZE, MAX_BATCHES, NotificationRetentionCron, RETENTION_DAYS } from '../notification-retention.cron';

const DAY_MS = 24 * 60 * 60 * 1000;

const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), verbose: vi.fn() };

const isSqlTemplate = (value: unknown): value is TemplateStringsArray =>
  Array.isArray(value) && Object.prototype.hasOwnProperty.call(value, 'raw');

function capturedDelete(call: readonly unknown[]) {
  const first = call[0];
  if (!isSqlTemplate(first)) throw new Error('expected a sql template');
  const captured = captureSql(first, call.slice(1));
  return { sql: captured.sql.replace(/\s+/g, ' ').trim(), values: captured.values };
}

function build(options: { executeRaw: Mock; remaining?: number }) {
  const count = vi.fn().mockResolvedValue(options.remaining ?? 0);
  const prisma = { $executeRaw: options.executeRaw, notification: { count } };
  const cron = new NotificationRetentionCron(prisma as unknown as PrismaClient, logger as never);
  return { cron, count };
}

describe('NotificationRetentionCron', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers().setSystemTime(new Date('2026-11-27T08:00:00.000Z'));
  });

  afterEach(() => vi.useRealTimers());

  it('deletes only read, visible rows older than the window, in LIMITed batches', async () => {
    const executeRaw = vi.fn().mockResolvedValue(0);
    const { cron } = build({ executeRaw });

    await cron.pruneReadNotifications();

    expect(executeRaw).toHaveBeenCalledTimes(1);
    const { sql, values } = capturedDelete(executeRaw.mock.calls[0]);
    expect(sql).toBe(
      'DELETE FROM "Notification" WHERE id IN (SELECT id FROM "Notification" WHERE visible = true AND "readAt" < ? LIMIT ?)',
    );
    expect(RETENTION_DAYS).toBe(90);
    expect(values).toEqual([new Date(Date.now() - 90 * DAY_MS), BATCH_SIZE]);
  });

  it('stops after the first short batch without counting the backlog or logging', async () => {
    const executeRaw = vi.fn().mockResolvedValue(0);
    const { cron, count } = build({ executeRaw });

    await cron.pruneReadNotifications();

    expect(executeRaw).toHaveBeenCalledTimes(1);
    expect(count).not.toHaveBeenCalled();
    expect(logger.log).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('keeps batching while batches come back full and stops on the first short batch', async () => {
    const executeRaw = vi
      .fn()
      .mockResolvedValueOnce(BATCH_SIZE)
      .mockResolvedValueOnce(BATCH_SIZE)
      .mockResolvedValueOnce(12)
      .mockResolvedValue(0);
    const { cron } = build({ executeRaw });

    await cron.pruneReadNotifications();

    expect(executeRaw).toHaveBeenCalledTimes(3);
    expect(logger.log).toHaveBeenCalledWith(`Purged ${BATCH_SIZE * 2 + 12} read notifications older than 90 days`);
  });

  it('stops at the batch cap and warns with the backlog still over the window', async () => {
    const executeRaw = vi.fn().mockResolvedValue(BATCH_SIZE);
    const { cron, count } = build({ executeRaw, remaining: 42 });

    await cron.pruneReadNotifications();

    expect(executeRaw).toHaveBeenCalledTimes(MAX_BATCHES);
    expect(count).toHaveBeenCalledWith({
      where: { visible: true, readAt: { lt: new Date(Date.now() - RETENTION_DAYS * DAY_MS) } },
    });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('42 read notifications remain older than 90 days'),
    );
  });

  it('logs the failure instead of throwing when a batch delete rejects', async () => {
    const executeRaw = vi.fn().mockRejectedValue(new Error('deadlock detected'));
    const { cron } = build({ executeRaw });

    await expect(cron.pruneReadNotifications()).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledWith('Notification retention cleanup failed: deadlock detected');
  });
});
