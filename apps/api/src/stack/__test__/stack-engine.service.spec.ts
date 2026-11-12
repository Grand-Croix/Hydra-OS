import { StackProvisioningStatus } from '@repo/database';
import type { AllocationEvent, Dispatcher, StackEngineDeps } from '@repo/stack-core';
import type { Redis } from 'ioredis';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { OrgDeviceAllocator } from '../org-device-allocator';
import type { PrismaStackStore } from '../prisma-stack-store';
import { StackEngineService } from '../stack-engine.service';
import type { StackProvisioningService } from '../stack-provisioning.service';

const engineDeps: StackEngineDeps[] = [];

vi.mock('@repo/stack-core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@repo/stack-core')>();
  class FakeStackEngine {
    constructor(deps: StackEngineDeps) {
      engineDeps.push(deps);
    }
    async init(): Promise<void> {}
  }
  return { ...actual, StackEngine: FakeStackEngine };
});

describe('StackEngineService (inert until provisioning is wired)', () => {
  const upsert = vi.fn();
  const provisionAllocatedHost = vi.fn();
  const dispatcher: Dispatcher = { dispatch: vi.fn() };
  let service: StackEngineService;

  const allocation: AllocationEvent = {
    stackUid: 'stack-1',
    stackName: 'demo',
    deviceId: 'server-1',
    role: 'worker',
    image: 'ubuntu-24.04',
    sshKeys: ['ssh-ed25519 AAAA'],
  };

  beforeEach(() => {
    engineDeps.length = 0;
    upsert.mockReset().mockResolvedValue({});
    provisionAllocatedHost.mockReset();
    service = new StackEngineService(
      {} as PrismaStackStore,
      {} as OrgDeviceAllocator,
      { stackProvisioning: { upsert } } as unknown as PrismaClient,
      { provisionAllocatedHost } as unknown as StackProvisioningService,
      {} as Redis,
      dispatcher,
    );
  });

  async function leaderDeps(): Promise<StackEngineDeps> {
    await service.becomeLeader();
    expect(engineDeps).toHaveLength(1);
    return engineDeps[0];
  }

  it('push-dispatches through the bound dispatcher instead of observing external agent status', async () => {
    const deps = await leaderDeps();
    expect(deps.observeExternalStatus).toBe(false);
    expect(deps.dispatcher).toBe(dispatcher);
  });

  it('runs without a certificate authority', async () => {
    const deps = await leaderDeps();
    expect(deps.ca).toBeUndefined();
  });

  it('records a StackProvisioning row on allocation without provisioning the server', async () => {
    const deps = await leaderDeps();
    deps.onAllocate?.(allocation);
    await vi.waitFor(() => expect(upsert).toHaveBeenCalledTimes(1));

    expect(upsert).toHaveBeenCalledWith({
      where: { stackId_hostId: { stackId: 'stack-1', hostId: 'server-1' } },
      create: {
        stackId: 'stack-1',
        hostId: 'server-1',
        serverId: 'server-1',
        requestId: 'stack-1:server-1',
        status: StackProvisioningStatus.requested,
      },
      update: { serverId: 'server-1', status: StackProvisioningStatus.requested },
    });
    expect(provisionAllocatedHost).not.toHaveBeenCalled();
  });
});
