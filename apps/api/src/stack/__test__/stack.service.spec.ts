import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { StackPhase } from '@repo/database';
import type { Redis } from 'ioredis';
import type { ContextService } from 'src/common/context/context.service';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PrismaStackStore } from '../prisma-stack-store';
import { StackService } from '../stack.service';

describe('StackService', () => {
  const findFirst = vi.fn();
  const redisGet = vi.fn();
  let service: StackService;

  beforeEach(() => {
    vi.unstubAllEnvs();
    findFirst.mockReset();
    redisGet.mockReset();
    service = new StackService(
      { stack: { findFirst } } as unknown as PrismaClient,
      { organizationId: 'org-a' } as unknown as ContextService,
      {} as PrismaStackStore,
      { get: redisGet } as unknown as Redis,
    );
  });

  it('reads the graph snapshot under the owning organization so tenants never share a cache key', async () => {
    findFirst.mockResolvedValue({ id: 'stack-1', organizationId: 'org-a', name: 'demo', phase: StackPhase.Fulfilled });
    redisGet.mockResolvedValue(JSON.stringify({ id: 'stack-1', phase: 'Fulfilled' }));

    await expect(service.getGraph('stack-1')).resolves.toEqual({ id: 'stack-1', phase: 'Fulfilled' });

    expect(findFirst).toHaveBeenCalledWith({ where: { id: 'stack-1', organizationId: 'org-a', deletedAt: null } });
    expect(redisGet).toHaveBeenCalledWith('stack:graph:org-a:stack-1');
  });

  it('404s before touching the cache when the caller does not own the stack', async () => {
    findFirst.mockResolvedValue(null);

    await expect(service.getGraph('stack-of-org-b')).rejects.toBeInstanceOf(NotFoundException);
    expect(redisGet).not.toHaveBeenCalled();
  });

  it('answers 403 when a caller submits a local image ref the hub refuses to read', async () => {
    vi.stubEnv('STACK_LOCAL_IMAGE_REFS', '');

    await expect(service.validate({ image: 'file:///etc/passwd' })).rejects.toBeInstanceOf(ForbiddenException);
  });
});
