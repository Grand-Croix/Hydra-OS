import { RequestSource } from '@repo/database';
import type { ContextService } from 'src/common/context/context.service';
import type { LoggerService } from 'src/logger/logger.service';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { IpamChangelogWriter } from '../changelog.writer';

describe('IpamChangelogWriter', () => {
  const prisma = { changelog: { create: vi.fn() } };
  const context: { identity: { organizationId: string } | null; resolveActor: Mock } = {
    identity: { organizationId: 'org-1' },
    resolveActor: vi.fn(),
  };
  const logger = { error: vi.fn() };
  const writer = new IpamChangelogWriter(
    prisma as unknown as PrismaClient,
    context as unknown as ContextService,
    logger as unknown as LoggerService,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    context.identity = { organizationId: 'org-1' };
    context.resolveActor.mockReturnValue({ actorId: 'user-1', actorType: RequestSource.UI });
  });

  it('records the change against the caller organization and actor', async () => {
    await writer.record('Vrf', 'v-1', { id: 'v-1', name: 'old' }, { id: 'v-1', name: 'new' });

    expect(prisma.changelog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tableName: 'Vrf',
        pk: 'v-1',
        diff: { name: { before: 'old', after: 'new' } },
        organizationId: 'org-1',
        actorId: 'user-1',
        actorType: RequestSource.UI,
      }),
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs a failed write and resolves so the committed edit still succeeds', async () => {
    prisma.changelog.create.mockRejectedValue(new Error('connection lost'));

    await expect(writer.record('Vrf', 'v-1', null, { id: 'v-1' })).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('connection lost'));
  });

  it('logs and resolves when the actor cannot be resolved', async () => {
    context.resolveActor.mockImplementation(() => {
      throw new Error('no request context');
    });

    await expect(writer.record('Vrf', 'v-1', null, { id: 'v-1' })).resolves.toBeUndefined();

    expect(prisma.changelog.create).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('no request context'));
  });

  it('records a null organization without a caller identity', async () => {
    context.identity = null;

    await writer.record('Vrf', 'v-1', null, { id: 'v-1' });

    expect(prisma.changelog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ organizationId: null }),
    });
  });
});
