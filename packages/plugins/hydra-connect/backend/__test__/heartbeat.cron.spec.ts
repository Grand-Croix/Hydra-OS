// HeartbeatCron on two hub replicas sharing one in-memory Redis: one heartbeat per tick, none while dormant.
import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HeartbeatCron } from '../heartbeat.cron';
import { configWith, fakeRedis } from './connector-fakes';

function twoReplicas(enabled = true) {
  const store = new Map<string, string>();
  const heartbeat = vi.fn(async () => undefined);
  const config = configWith({ enabled });
  return {
    store,
    heartbeat,
    first: new HeartbeatCron(config, { heartbeat }, fakeRedis(store)),
    second: new HeartbeatCron(config, { heartbeat }, fakeRedis(store)),
  };
}

describe('HeartbeatCron', () => {
  afterEach(() => vi.restoreAllMocks());

  it('heartbeats once per tick across replicas', async () => {
    const { heartbeat, first, second } = twoReplicas();

    await first.tick();
    await second.tick();

    expect(heartbeat).toHaveBeenCalledOnce();
  });

  it('heartbeats again once the tick lock expires', async () => {
    const { heartbeat, store, first, second } = twoReplicas();

    await first.tick();
    store.clear();
    await second.tick();

    expect(heartbeat).toHaveBeenCalledTimes(2);
  });

  it('does nothing while dormant', async () => {
    const { heartbeat, store, first } = twoReplicas(false);

    await first.tick();

    expect(heartbeat).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });

  it('logs a failed heartbeat instead of throwing', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { heartbeat, first } = twoReplicas();
    heartbeat.mockRejectedValueOnce(new Error('db down'));

    await expect(first.tick()).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledWith(expect.stringContaining('db down'));
  });
});
