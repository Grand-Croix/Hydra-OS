// The plugin page's status and the shared usage-notice dismissal: only the instance operator reaches either.
import type { PluginRequestContext } from '@hydrahost/plugin-sdk';
import { createTestRequestContext } from '@hydrahost/plugin-sdk/testing';
import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { StatusService } from '../status.service';
import { BASE_URL, configWith, fakeInstances, INSTANCE_ID, instanceRow } from './connector-fakes';

function fakeUsageNotice(initial: Date | null = null) {
  const state = { dismissedAt: initial };
  return {
    state,
    dismissedAt: vi.fn(async () => state.dismissedAt),
    dismiss: vi.fn(async () => {
      state.dismissedAt ??= new Date('2026-11-23T00:00:00Z');
    }),
  };
}

function service(
  ctx: PluginRequestContext,
  usageNotice = fakeUsageNotice(),
  audit = { record: vi.fn(async () => {}) },
) {
  return new StatusService(ctx, configWith(), fakeInstances(instanceRow()), usageNotice, audit);
}

describe('StatusService', () => {
  it('refuses a caller outside the instance operator organization before reading the row', async () => {
    const instances = fakeInstances(instanceRow());
    const ctx = createTestRequestContext({
      requireInstanceOperator: () => {
        throw new ForbiddenException('This action is restricted to the instance operator');
      },
    });

    await expect(
      new StatusService(ctx, configWith(), instances, fakeUsageNotice(), { record: vi.fn() }).status(),
    ).rejects.toThrow(ForbiddenException);
    expect(instances.find).not.toHaveBeenCalled();
  });

  it('gives the instance operator the registration status', async () => {
    const registeredAt = new Date('2026-11-01T00:00:00Z');
    const requirePermission = vi.fn();
    const ctx = createTestRequestContext({ isInstanceOperator: true, requirePermission });

    const status = await new StatusService(
      ctx,
      configWith(),
      fakeInstances(instanceRow({ registeredAt })),
      fakeUsageNotice(),
      { record: vi.fn() },
    ).status();

    expect(requirePermission).toHaveBeenCalledWith('hydra-connect', 'read');
    expect(status).toEqual({
      enabled: true,
      url: BASE_URL,
      registered: true,
      instanceId: INSTANCE_ID,
      registeredAt,
      lastHeartbeatAt: null,
      lastEventSentAt: null,
      updateNotice: null,
      usageNoticeDismissedAt: null,
    });
  });

  it('dismisses the usage notice for every operator and audits it once', async () => {
    const usageNotice = fakeUsageNotice();
    const audit = { record: vi.fn(async () => {}) };
    const svc = service(createTestRequestContext({ isInstanceOperator: true }), usageNotice, audit);

    const first = await svc.dismissUsageNotice();
    const second = await svc.dismissUsageNotice();

    expect(first.usageNoticeDismissedAt).toEqual(new Date('2026-11-23T00:00:00Z'));
    expect(second.usageNoticeDismissedAt).toEqual(first.usageNoticeDismissedAt);
    expect(audit.record).toHaveBeenCalledOnce();
    expect(audit.record).toHaveBeenCalledWith({ action: 'usage-notice.dismiss' });
  });

  it('leaves the notice up when the audit write fails', async () => {
    const usageNotice = fakeUsageNotice();
    const audit = { record: vi.fn(async () => Promise.reject(new Error('event log down'))) };

    await expect(
      service(createTestRequestContext({ isInstanceOperator: true }), usageNotice, audit).dismissUsageNotice(),
    ).rejects.toThrow('event log down');
    expect(usageNotice.dismiss).not.toHaveBeenCalled();
  });

  it('refuses an api key, so only a person dismisses the notice', async () => {
    const usageNotice = fakeUsageNotice();
    const ctx = createTestRequestContext({
      isInstanceOperator: true,
      requireSessionAuth: () => {
        throw new ForbiddenException('Session authentication required');
      },
    });

    await expect(service(ctx, usageNotice).dismissUsageNotice()).rejects.toThrow(ForbiddenException);
    expect(usageNotice.dismiss).not.toHaveBeenCalled();
  });
});
