// CommandPollerService against a stubbed fetch: dispatch and ack, leader election over a shared in-memory
// Redis (two pollers stand in for two replicas), backoff, and shutdown. sleep() is stubbed to resolve at once.
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CommandPollerService } from '../command-poller.service';
import { ConnectClient } from '../connect.client';
import { COMMANDS_BACKOFF_BASE_MS, COMMANDS_IDLE_MS, COMMANDS_LEADER_KEY } from '../connector.constants';
import type { InstanceRow } from '../instance.repository';
import { configWith, fakeInstances, fakeRedis, instanceRow, stubHydraConnect, type FetchMock } from './connector-fakes';

const POLL = '/api/v1/commands';
const UNKNOWN_COMMAND_ID = 'cmd_01h455vb4pex5vsknk084sn02q';
const NOTICE_ID = 'cmd_01h455vb4pex5vsknk084sn02r';
const UNKNOWN_ID = 'cmd_01h455vb4pex5vsknk084sn02s';
const ackPath = (id: string) => `${POLL}/${id}/ack`;

const command = (id: string, type: string, payload: unknown = {}) => ({
  id,
  type,
  payload,
  createdAt: '2026-10-01T12:00:00.000Z',
  expiresAt: '2026-10-02T12:00:00.000Z',
});

const INSTANCE = instanceRow({ apiKey: 'hck_key' });

const acks = (fetchMock: FetchMock) =>
  fetchMock.mock.calls
    .filter(([url]) => new URL(url).pathname.endsWith('/ack'))
    .map(([url, init]) => [new URL(url).pathname, JSON.parse(String(init?.body))]);

const built: CommandPollerService[] = [];

class TestPoller extends CommandPollerService {
  readonly sleeps: number[] = [];
  stopAfter = Infinity;

  protected override async sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    if (this.sleeps.length >= this.stopAfter) await this.onApplicationShutdown();
  }

  takeLead(): Promise<boolean> {
    return this.lead();
  }

  renewLead(): Promise<void> {
    return this.renew();
  }

  isRunning(): boolean {
    return this.running;
  }
}

function build(current: InstanceRow | null = INSTANCE, options: { store?: Map<string, string> } = {}) {
  const config = configWith();
  const instances = fakeInstances(current);
  const redis = fakeRedis(options.store);
  const poller = new TestPoller(config, new ConnectClient(config), instances, redis);
  built.push(poller);
  const runUntilSleeps = async (count: number) => {
    poller.stopAfter = count;
    poller.start();
    await vi.waitFor(() => expect(poller.sleeps.length).toBeGreaterThanOrEqual(count));
  };
  return { poller, instances, redis, runUntilSleeps };
}

describe('CommandPollerService', () => {
  let warned: string[];
  let logged: string[];

  beforeEach(() => {
    warned = [];
    logged = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
      logged.push(String(message));
    });
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((message: unknown) => {
      warned.push(String(message));
    });
  });

  afterEach(async () => {
    await Promise.all(built.splice(0).map((poller) => poller.onApplicationShutdown()));
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('long-polls with waitSeconds, records an update notice, acks an unknown command type as unsupported', async () => {
    const fetchMock = stubHydraConnect({
      [POLL]: [
        {
          status: 200,
          body: {
            commands: [
              command(UNKNOWN_COMMAND_ID, 'unknown_command'),
              command(NOTICE_ID, 'update_notice', { version: '2.4.0', url: 'https://example.test/r/2.4.0' }),
            ],
          },
        },
      ],
      [ackPath(UNKNOWN_COMMAND_ID)]: [{ status: 200, body: {} }],
      [ackPath(NOTICE_ID)]: [{ status: 200, body: {} }],
    });
    const { poller, instances } = build();
    await poller.takeLead();

    await expect(poller.pollOnce(INSTANCE)).resolves.toBe(true);

    const [pollUrl, pollInit] = fetchMock.mock.calls[0] ?? [];
    expect(new URL(String(pollUrl)).searchParams.get('waitSeconds')).toBe('30');
    expect(new Headers(pollInit?.headers).get('x-api-key')).toBe('hck_key');
    expect(instances.state.row).toMatchObject({
      updateNoticeVersion: '2.4.0',
      updateNoticeUrl: 'https://example.test/r/2.4.0',
      updateNoticeAt: new Date('2026-10-01T12:00:00.000Z'),
    });
    expect(acks(fetchMock)).toEqual([
      [ackPath(UNKNOWN_COMMAND_ID), { result: { error: 'unsupported' } }],
      [ackPath(NOTICE_ID), { result: {} }],
    ]);
  });

  it('acks unknown command types as unsupported', async () => {
    const fetchMock = stubHydraConnect({
      [POLL]: [{ status: 200, body: { commands: [command(UNKNOWN_ID, 'reboot_everything')] } }],
      [ackPath(UNKNOWN_ID)]: [{ status: 200, body: {} }],
    });
    const { poller } = build();
    await poller.takeLead();

    await expect(poller.pollOnce(INSTANCE)).resolves.toBe(true);

    expect(acks(fetchMock)).toEqual([[ackPath(UNKNOWN_ID), { result: { error: 'unsupported' } }]]);
  });

  it('retries a failed ack with the same result without handling the command again', async () => {
    const notice = command(NOTICE_ID, 'update_notice', { version: '2.4.0', url: 'https://example.test/r/2.4.0' });
    const poll = { status: 200, body: { commands: [notice] } };
    const fetchMock = stubHydraConnect({
      [POLL]: [poll, poll],
      [ackPath(NOTICE_ID)]: [{ status: 502 }, { status: 200, body: {} }],
    });
    const { poller, instances } = build();
    await poller.takeLead();

    await expect(poller.pollOnce(INSTANCE)).resolves.toBe(false);
    await expect(poller.pollOnce(INSTANCE)).resolves.toBe(true);

    expect(instances.recordUpdateNotice).toHaveBeenCalledOnce();
    expect(acks(fetchMock)).toEqual([
      [ackPath(NOTICE_ID), { result: {} }],
      [ackPath(NOTICE_ID), { result: {} }],
    ]);
  });

  it('backs off exponentially on a 5xx and a timeout without crashing, and resets after a good poll', async () => {
    stubHydraConnect({
      [POLL]: [
        { status: 503 },
        new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
        { status: 200, body: { commands: [] } },
        { status: 500 },
      ],
    });
    const { poller, runUntilSleeps } = build();

    await runUntilSleeps(3);

    expect(poller.sleeps).toEqual([COMMANDS_BACKOFF_BASE_MS, COMMANDS_BACKOFF_BASE_MS * 2, COMMANDS_BACKOFF_BASE_MS]);
    expect(warned).toContainEqual(expect.stringContaining('HTTP 503'));
    expect(warned).toContainEqual(expect.stringContaining('timeout'));
  });

  it('does not poll while another replica holds the leader lock', async () => {
    const fetchMock = stubHydraConnect({});
    const { poller, redis, runUntilSleeps } = build();
    redis.store.set(COMMANDS_LEADER_KEY, 'another-replica');

    await runUntilSleeps(2);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(poller.sleeps).toEqual([COMMANDS_IDLE_MS, COMMANDS_IDLE_MS]);
    expect(redis.store.get(COMMANDS_LEADER_KEY)).toBe('another-replica');
  });

  it('lets exactly one of two replicas lead', async () => {
    const store = new Map<string, string>();
    const first = build(INSTANCE, { store });
    const second = build(INSTANCE, { store });

    const led = await Promise.all([first.poller.takeLead(), second.poller.takeLead()]);

    expect(led.filter(Boolean)).toHaveLength(1);
  });

  it('steps down when the lock now holds another token', async () => {
    const { poller, redis } = build();
    await poller.takeLead();
    redis.store.set(COMMANDS_LEADER_KEY, 'another-replica');

    await poller.renewLead();

    expect(warned).toContainEqual(expect.stringMatching(/Lost the Hydra Connect command poll lock/));
    await poller.onApplicationShutdown();
    expect(redis.store.get(COMMANDS_LEADER_KEY)).toBe('another-replica');
  });

  it('logs taking the leader lock once, not on every renew', async () => {
    const { poller } = build();

    await poller.takeLead();
    await poller.renewLead();
    await poller.takeLead();
    await poller.renewLead();

    expect(logged.filter((message) => message === 'Took the Hydra Connect command poll lock')).toHaveLength(1);
    expect(warned).toEqual([]);
  });

  it('logs a failed registration read and keeps polling', async () => {
    const fetchMock = stubHydraConnect({});
    const { instances, runUntilSleeps } = build(null);
    instances.find.mockRejectedValueOnce(new Error('connection refused'));

    await runUntilSleeps(2);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(warned).toContainEqual(expect.stringMatching(/could not read the registration: connection refused/));
  });

  it('does not poll before the hub has registered', async () => {
    const fetchMock = stubHydraConnect({});
    const { redis, runUntilSleeps } = build(null);

    await runUntilSleeps(1);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(redis.store.has(COMMANDS_LEADER_KEY)).toBe(false);
  });

  it('does not start while dormant', async () => {
    const fetchMock = stubHydraConnect({});
    const config = configWith({ enabled: false });
    const instances = fakeInstances(INSTANCE);
    const poller = new TestPoller(config, new ConnectClient(config), instances, fakeRedis());

    poller.onApplicationBootstrap();

    expect(poller.isRunning()).toBe(false);
    expect(instances.find).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('aborts the in-flight poll and releases the lock on shutdown', async () => {
    const fetchMock = stubHydraConnect({ [POLL]: ['hang'] });
    const { poller, redis } = build();

    poller.onApplicationBootstrap();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(redis.store.has(COMMANDS_LEADER_KEY)).toBe(true);

    await poller.onApplicationShutdown();

    await vi.waitFor(() => expect(poller.isRunning()).toBe(false));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(poller.sleeps).toEqual([]);
    expect(redis.store.has(COMMANDS_LEADER_KEY)).toBe(false);
  });
});
