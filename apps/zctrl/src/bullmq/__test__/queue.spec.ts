import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContextLogger } from '../../logger/logger.service';
import type { ZctrlLocalPlanPersister } from '../../saga-framework/plan-manager-holder';
import { KEY_SIZE } from '../../zone-crypto/auth-dh.types';
import { resetZoneCryptoConfigForTests } from '../../zone-crypto/zone-crypto.config';
import type { ZoneCryptoService, ZoneCryptoSnapshot } from '../../zone-crypto/zone-crypto.service';
import { resetBullmqConfigForTests } from '../bullmq.config';
import { makeJobId } from '../job-id';
import {
  BullmqQueueService,
  type BullmqQueue,
  type BullmqQueueFactory,
  type JobAddOptions,
  type SharedOpsClient,
} from '../queue.service';

interface AddCall {
  name: string;
  data: Record<string, unknown>;
  opts: JobAddOptions;
}

class FakeJob {
  removed = 0;

  constructor(private readonly state: string) {}

  async getState(): Promise<string> {
    return this.state;
  }

  async remove(): Promise<void> {
    this.removed += 1;
  }
}

class FakeQueue implements BullmqQueue {
  readonly added: AddCall[] = [];
  readonly jobs = new Map<string, FakeJob>();
  closed = 0;
  stateError?: Error;

  constructor(private readonly onAdd?: () => void) {}

  async add(name: string, data: Record<string, unknown>, opts: JobAddOptions): Promise<unknown> {
    this.added.push({ name, data, opts });
    if (this.onAdd) this.onAdd();
    return {};
  }

  async remove(jobId: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (job === undefined) throw new Error('Job not found');
    await job.remove();
    this.jobs.delete(jobId);
  }

  async getJobState(jobId: string): Promise<string | null> {
    if (this.stateError !== undefined) throw this.stateError;
    const job = this.jobs.get(jobId);
    return job === undefined ? null : job.getState();
  }

  async close(): Promise<void> {
    this.closed += 1;
  }
}

class FakeClient implements SharedOpsClient {
  closed = 0;
  async aclose(): Promise<void> {
    this.closed += 1;
  }
}

function makeFactory(queue: BullmqQueue): {
  factory: BullmqQueueFactory;
  client: FakeClient;
  createCount: () => number;
} {
  const client = new FakeClient();
  let createCount = 0;
  const factory: BullmqQueueFactory = {
    createSharedOpsClient: () => client,
    createQueue: () => {
      createCount += 1;
      return queue;
    },
  };
  return { factory, client, createCount: () => createCount };
}

function connError(): Error {
  const err = new Error('connection reset');
  (err as { code?: string }).code = 'ECONNRESET';
  return err;
}

beforeEach(() => {
  resetBullmqConfigForTests();
});

describe('makeJobId', () => {
  it('joins device id and suffix with a hyphen (colons in the id are preserved)', () => {
    expect(makeJobId(42, 'provision')).toBe('42-provision');
    expect(makeJobId('dev:123', 'wipe')).toBe('dev:123-wipe');
  });
});

describe('jobExistsInQueue', () => {
  it.each(['waiting', 'active', 'delayed', 'prioritized', 'waiting-children'])(
    'returns true for a live %s job',
    async (state) => {
      const queue = new FakeQueue();
      queue.jobs.set('42-provision', new FakeJob(state));
      const { factory } = makeFactory(queue);
      const service = new BullmqQueueService(factory);

      await expect(service.jobExistsInQueue('42-provision')).resolves.toBe(true);
    },
  );

  it.each(['completed', 'failed'])('returns false for a retained %s job', async (state) => {
    const queue = new FakeQueue();
    queue.jobs.set('42-provision', new FakeJob(state));
    const { factory } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    await expect(service.jobExistsInQueue('42-provision')).resolves.toBe(false);
  });

  it('returns false when the job id is free', async () => {
    const queue = new FakeQueue();
    const { factory } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    await expect(service.jobExistsInQueue('42-provision')).resolves.toBe(false);
  });

  it('returns true when the queue check fails', async () => {
    const queue = new FakeQueue();
    queue.stateError = new Error('Redis down');
    const { factory } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    await expect(service.jobExistsInQueue('42-provision')).resolves.toBe(true);
  });

  it('returns true when the queue state helper is unavailable', async () => {
    const queue: BullmqQueue = {
      add: async () => ({}),
      close: async () => undefined,
    };
    const { factory } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    await expect(service.jobExistsInQueue('42-provision')).resolves.toBe(true);
  });

  it('returns true when the lifecycle queue is unavailable', async () => {
    const service = new BullmqQueueService();

    await expect(service.jobExistsInQueue('42-provision')).resolves.toBe(true);
  });
});

describe('enqueueSagaJob', () => {
  it('returns false when the lifecycle queue is unavailable', async () => {
    const service = new BullmqQueueService();
    const result = await service.enqueueSagaJob({
      planId: 'plan-1',
      sagaName: 'provision',
      payload: { device_id: 42 },
      deviceId: 42,
    });
    expect(result).toBe(false);
  });

  it('adds a saga.run job with the plan jobId and snake_case payload', async () => {
    const queue = new FakeQueue();
    const { factory } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    const result = await service.enqueueSagaJob({
      planId: 'plan-2',
      sagaName: 'provision',
      payload: { device_id: 2 },
      deviceId: 2,
    });

    expect(result).toBe(true);
    expect(queue.added).toHaveLength(1);
    const [call] = queue.added;
    expect(call.name).toBe('saga.run');
    expect(call.data.plan_id).toBe('plan-2');
    expect(call.data.saga_name).toBe('provision');
    expect(call.data.device_id).toBe('2');
    expect(call.opts.jobId).toBe('2-provision-plan-2');
    expect(call.opts.attempts).toBe(2);
    expect(call.opts.removeOnComplete.count).toBe(100);
    expect(call.opts.removeOnFail.count).toBe(500);
  });

  it.each(['waiting', 'active', 'delayed', 'prioritized', 'waiting-children'])(
    'returns true without adding when the existing job is %s',
    async (state) => {
      const queue = new FakeQueue();
      const existing = new FakeJob(state);
      queue.jobs.set('2-provision-plan-2', existing);
      const { factory } = makeFactory(queue);
      const service = new BullmqQueueService(factory);

      const result = await service.enqueueSagaJob({
        planId: 'plan-2',
        sagaName: 'provision',
        payload: { device_id: 2 },
        deviceId: 2,
      });

      expect(result).toBe(true);
      expect(existing.removed).toBe(0);
      expect(queue.added).toHaveLength(0);
    },
  );

  it('removes an existing inactive job before adding', async () => {
    const queue = new FakeQueue();
    const existing = new FakeJob('completed');
    queue.jobs.set('2-provision-plan-2', existing);
    const { factory } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    const result = await service.enqueueSagaJob({
      planId: 'plan-2',
      sagaName: 'provision',
      payload: { device_id: 2 },
      deviceId: 2,
    });

    expect(result).toBe(true);
    expect(existing.removed).toBe(1);
    expect(queue.added).toHaveLength(1);
  });

  it('uses an explicit jobId when provided', async () => {
    const queue = new FakeQueue();
    const { factory } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    const result = await service.enqueueSagaJob({
      planId: 'plan-3',
      sagaName: 'inventory_collection',
      payload: { device_id: 'device-1' },
      deviceId: 'device-1',
      jobId: 'device-1-inventory_collection-ipxe',
    });

    expect(result).toBe(true);
    expect(queue.added).toHaveLength(1);
    expect(queue.added[0].opts.jobId).toBe('device-1-inventory_collection-ipxe');
  });

  it('dedups against a live job stored under the explicit jobId', async () => {
    const queue = new FakeQueue();
    const existing = new FakeJob('active');
    queue.jobs.set('device-1-inventory_collection-ipxe', existing);
    const { factory } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    const result = await service.enqueueSagaJob({
      planId: 'plan-4',
      sagaName: 'inventory_collection',
      payload: { device_id: 'device-1' },
      deviceId: 'device-1',
      jobId: 'device-1-inventory_collection-ipxe',
    });

    expect(result).toBe(true);
    expect(existing.removed).toBe(0);
    expect(queue.added).toHaveLength(0);
  });

  it.each(['completed', 'failed'])(
    'removes an existing %s job stored under the explicit jobId before adding',
    async (state) => {
      const queue = new FakeQueue();
      const existing = new FakeJob(state);
      queue.jobs.set('device-1-inventory_collection-ipxe', existing);
      const { factory } = makeFactory(queue);
      const service = new BullmqQueueService(factory);

      const result = await service.enqueueSagaJob({
        planId: 'plan-4',
        sagaName: 'inventory_collection',
        payload: { device_id: 'device-1' },
        deviceId: 'device-1',
        jobId: 'device-1-inventory_collection-ipxe',
      });

      expect(result).toBe(true);
      expect(existing.removed).toBe(1);
      expect(queue.added).toHaveLength(1);
      expect(queue.added[0].opts.jobId).toBe('device-1-inventory_collection-ipxe');
    },
  );

  it('uses the aggressive retention tier for ephemeral sagas', async () => {
    const queue = new FakeQueue();
    const { factory } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    await service.enqueueSagaJob({
      planId: 'plan-hc',
      sagaName: 'device_health_check',
      payload: {},
      deviceId: 7,
    });

    const [call] = queue.added;
    expect(call.opts.removeOnComplete.count).toBe(3);
    expect(call.opts.removeOnFail.count).toBe(10);
  });

  it('does NOT reset the shared queue on a non-connection failure', async () => {
    const queue = new FakeQueue(() => {
      throw new Error('Redis down');
    });
    const { factory, client, createCount } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    const result = await service.enqueueSagaJob({
      planId: 'plan-fail',
      sagaName: 'deprovision',
      payload: { device_id: 99 },
      deviceId: 99,
    });

    expect(result).toBe(false);
    await service.getLifecycleQueue();
    expect(createCount()).toBe(1);
    expect(client.closed).toBe(0);
  });

  it('resets the shared queue + client on a connection failure', async () => {
    const queue = new FakeQueue(() => {
      throw connError();
    });
    const { factory, client, createCount } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    const result = await service.enqueueSagaJob({
      planId: 'plan-fail',
      sagaName: 'deprovision',
      payload: { device_id: 99 },
      deviceId: 99,
    });

    expect(result).toBe(false);
    expect(queue.closed).toBe(1);
    expect(client.closed).toBe(1);
    await service.getLifecycleQueue();
    expect(createCount()).toBe(2);
  });
});

class FakePlanManager implements ZctrlLocalPlanPersister {
  readonly persisted: string[] = [];
  readonly existing = new Set<string>();
  fail = false;

  async persistInitialPlan(planId: string): Promise<boolean> {
    if (this.fail) throw new Error('redis down');
    if (this.existing.has(planId)) return true;
    this.persisted.push(planId);
    this.existing.add(planId);
    return true;
  }
}

describe('enqueueSagaJob — zctrl-local plan persistence', () => {
  function serviceWith(pm: FakePlanManager | undefined, queue: BullmqQueue): BullmqQueueService {
    const { factory } = makeFactory(queue);
    return new BullmqQueueService(factory, undefined, undefined, pm === undefined ? undefined : () => pm);
  }

  const zctrlLocalArgs = {
    planId: 'plan-bl',
    sagaName: 'inventory_collection',
    payload: { device_id: 9 },
    deviceId: 9,
    zctrlLocal: true,
  } as const;

  it('persists the plan before adding the job', async () => {
    const queue = new FakeQueue();
    const pm = new FakePlanManager();
    let addedCountWhenPersisted = -1;
    const persist = pm.persistInitialPlan.bind(pm);
    pm.persistInitialPlan = async (planId: string) => {
      addedCountWhenPersisted = queue.added.length;
      return persist(planId);
    };

    const result = await serviceWith(pm, queue).enqueueSagaJob({ ...zctrlLocalArgs });

    expect(result).toBe(true);
    expect(pm.persisted).toEqual(['plan-bl']);
    expect(addedCountWhenPersisted).toBe(0);
    expect(queue.added).toHaveLength(1);
  });

  it('does not recreate an already-persisted plan', async () => {
    const queue = new FakeQueue();
    const pm = new FakePlanManager();
    pm.existing.add('plan-bl');

    const result = await serviceWith(pm, queue).enqueueSagaJob({ ...zctrlLocalArgs });

    expect(result).toBe(true);
    expect(pm.persisted).toEqual([]);
    expect(queue.added).toHaveLength(1);
  });

  it('refuses to enqueue when no PlanManager is wired', async () => {
    const queue = new FakeQueue();

    const result = await serviceWith(undefined, queue).enqueueSagaJob({ ...zctrlLocalArgs });

    expect(result).toBe(false);
    expect(queue.added).toHaveLength(0);
  });

  it('does not enqueue when plan persistence fails', async () => {
    const queue = new FakeQueue();
    const pm = new FakePlanManager();
    pm.fail = true;

    const result = await serviceWith(pm, queue).enqueueSagaJob({ ...zctrlLocalArgs });

    expect(result).toBe(false);
    expect(queue.added).toHaveLength(0);
  });
});

describe('enqueueSagaJob — zone crypto required', () => {
  const args = {
    planId: 'plan-bl',
    sagaName: 'inventory_collection',
    payload: { device_id: 9 },
    deviceId: 9,
    zctrlLocal: true,
    removeExisting: true,
    jobId: 'job-bl',
  } as const;

  function build(snapshot: ZoneCryptoSnapshot | null): {
    service: BullmqQueueService;
    queue: FakeQueue;
    persistInitialPlan: ReturnType<typeof vi.spyOn>;
    warning: ReturnType<typeof vi.fn>;
    seeded: FakeJob;
  } {
    const queue = new FakeQueue();
    const seeded = new FakeJob('completed');
    queue.jobs.set(args.jobId, seeded);
    const pm = new FakePlanManager();
    const persistInitialPlan = vi.spyOn(pm, 'persistInitialPlan');
    const warning = vi.fn(async () => {});
    const logger = { warning } as unknown as ContextLogger;
    const zoneCrypto = { get: () => snapshot } as unknown as ZoneCryptoService;
    const { factory } = makeFactory(queue);
    const service = new BullmqQueueService(factory, logger, zoneCrypto, () => pm);
    return { service, queue, persistInitialPlan, warning, seeded };
  }

  afterEach(() => {
    vi.unstubAllEnvs();
    resetZoneCryptoConfigForTests();
  });

  it('skips a zone-controller-local enqueue while zone crypto is required and not loaded', async () => {
    vi.stubEnv('BROKKR_HUB_URL', 'https://hub.example.test');
    resetZoneCryptoConfigForTests();
    const { service, queue, persistInitialPlan, warning, seeded } = build(null);

    await expect(service.enqueueSagaJob({ ...args })).resolves.toBe(false);

    expect(queue.added).toEqual([]);
    expect(seeded.removed).toBe(0);
    expect(persistInitialPlan).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('reason=zone_crypto_required'));
  });

  it('still enqueues a zone-controller-local job on a dormant zone controller without zone crypto', async () => {
    vi.stubEnv('BROKKR_HUB_URL', '');
    resetZoneCryptoConfigForTests();
    const { service, queue } = build(null);

    await expect(service.enqueueSagaJob({ ...args })).resolves.toBe(true);

    expect(queue.added).toHaveLength(1);
    expect(queue.added[0]?.data.__bridge_local).toBe(true);
  });

  it('still enqueues a sealed zone-controller-local job once zone crypto is loaded', async () => {
    vi.stubEnv('BROKKR_HUB_URL', 'https://hub.example.test');
    resetZoneCryptoConfigForTests();
    const { service, queue } = build({
      zonePriv: Buffer.alloc(KEY_SIZE, 1),
      zctrlLocalRoot: Buffer.alloc(KEY_SIZE, 2),
      zonePub: Buffer.alloc(KEY_SIZE, 3),
      hubPub: Buffer.alloc(KEY_SIZE, 4),
      enrolledAt: 1_730_000_000_000,
    });

    await expect(service.enqueueSagaJob({ ...args })).resolves.toBe(true);

    expect(queue.added).toHaveLength(1);
    expect(queue.added[0]?.data).toHaveProperty('__bridge_local_ciphertext');
  });
});

describe('enqueueCollectionJob', () => {
  it('adds a collection.run job with stringified device id and dedup jobId', async () => {
    const queue = new FakeQueue();
    const { factory } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    const result = await service.enqueueCollectionJob({ deviceId: 42, jobId: 'test-job' });

    expect(result).toBe(true);
    expect(queue.added).toHaveLength(1);
    const [call] = queue.added;
    expect(call.name).toBe('collection.run');
    expect(call.data.device_id).toBe('42');
    expect(call.data.job_id).toBe('test-job');
    expect(call.opts.jobId).toBe('42-inventory_collection');
    expect(call.opts.attempts).toBe(2);
  });

  it('labels the payload with the inventory_collection saga name', async () => {
    const queue = new FakeQueue();
    const { factory } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    await service.enqueueCollectionJob({ deviceId: 42, jobId: 'test-job' });

    const [call] = queue.added;
    expect(call.data.saga_name).toBe('inventory_collection');
  });

  it('falls back to the generated plan id when no jobId is given', async () => {
    const queue = new FakeQueue();
    const { factory } = makeFactory(queue);
    const service = new BullmqQueueService(factory);

    await service.enqueueCollectionJob({ deviceId: 5 });

    const [call] = queue.added;
    expect(call.data.job_id).toBe(call.data.plan_id);
    expect(typeof call.data.plan_id).toBe('string');
  });

  it('returns false when the collection queue is unavailable', async () => {
    const service = new BullmqQueueService();
    const result = await service.enqueueCollectionJob({ deviceId: 42, jobId: 'test-job' });
    expect(result).toBe(false);
  });
});
