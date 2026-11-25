// UsageEventSender: subscribes to every hub event while on and to none while off, and posts each event's picked
// properties, the device included, never the payload, as one CloudEvent; a refused or failed send is dropped. Fetch is stubbed.
import type { BrokkrEventMap } from '@hydrahost/plugin-sdk';
import { IngestEventsBodySchema } from '@repo/hydra-connect-client';
import { afterEach, describe, expect, it } from 'vitest';

import { ConnectClient } from '../connect.client';
import type { InstanceRow } from '../instance.repository';
import { toHydraConnectEvent, UsageEventSender } from '../usage-event.sender';
import { USAGE_EVENT_NAMES } from '../usage-events';
import {
  API_KEY,
  configWith,
  fakeInstances,
  INSTANCE_ID,
  instanceRow,
  requestsTo,
  stubHydraConnect,
  type FetchMock,
} from './connector-fakes';
import { fakeEventBus } from './event-bus-fake';
import { DEVICE } from './usage-fixtures';

const EVENTS = '/api/v1/events';
const ingestOk = { status: 200, body: { accepted: 1, duplicates: 0 } };

const provisionFailed: BrokkrEventMap['provision.failed'] = {
  jobId: 'job-1',
  jobType: 'Provision',
  deviceId: 'device-1',
  deploymentId: 'deployment-1',
  organizationId: 'org-1',
  reason: 'bridge_failed',
  error: 'disk /dev/sda on host gpu-17.acme.internal failed SMART',
  customerNotified: true,
  device: DEVICE,
};

function build(row: InstanceRow | null = instanceRow(), enabled = true) {
  const config = configWith({ enabled });
  const { bus, events, off, fire } = fakeEventBus();
  const instances = fakeInstances(row);
  const sender = new UsageEventSender(bus, new ConnectClient(config), instances, config);
  return { sender, bus, events, off, fire, instances };
}

const sentEvents = (fetchMock: FetchMock) =>
  requestsTo(fetchMock, EVENTS).flatMap(
    ([, init]) => IngestEventsBodySchema.parse(JSON.parse(String(init?.body))).events,
  );

describe('toHydraConnectEvent', () => {
  it('wraps the properties as a CloudEvent typed by the bus event and sourced from the hub', () => {
    const now = new Date('2026-10-01T12:00:00.000Z');

    expect(toHydraConnectEvent('lifecycle.dispatched', { jobType: 'Commission' }, INSTANCE_ID, now, 'e-1')).toEqual({
      specversion: '1.0',
      id: 'e-1',
      source: `hydraos://${INSTANCE_ID}`,
      type: 'lifecycle.dispatched',
      time: '2026-10-01T12:00:00.000Z',
      datacontenttype: 'application/json',
      data: { jobType: 'Commission' },
    });
  });

  it('mints a fresh id per event', () => {
    const now = new Date();

    expect(toHydraConnectEvent('zone.deactivated', {}, INSTANCE_ID, now).id).not.toEqual(
      toHydraConnectEvent('zone.deactivated', {}, INSTANCE_ID, now).id,
    );
  });
});

describe('UsageEventSender', () => {
  afterEach(() => {
    stubHydraConnect({});
  });

  it('subscribes to every hub event while on, and unsubscribes on shutdown', () => {
    const { sender, events, off } = build();

    sender.onApplicationBootstrap();
    expect(events().sort()).toEqual([...USAGE_EVENT_NAMES].sort());

    sender.onApplicationShutdown();
    expect(off).toHaveBeenCalledTimes(USAGE_EVENT_NAMES.length);
  });

  it('subscribes to nothing while off', () => {
    const { sender, bus } = build(instanceRow(), false);

    sender.onApplicationBootstrap();

    expect(bus.on).not.toHaveBeenCalled();
  });

  it('posts one event with the picked properties and nothing from the payload itself, and records the send', async () => {
    const fetchMock = stubHydraConnect({ [EVENTS]: [ingestOk] });
    const { sender, fire, instances } = build();
    sender.onApplicationBootstrap();

    await fire('provision.failed', provisionFailed);

    expect(sentEvents(fetchMock)).toEqual([
      expect.objectContaining({
        type: 'provision.failed',
        source: `hydraos://${INSTANCE_ID}`,
        data: {
          jobId: 'job-1',
          jobType: 'Provision',
          deviceId: 'device-1',
          deploymentId: 'deployment-1',
          organizationId: 'org-1',
          device: DEVICE,
          reason: 'bridge_failed',
          customerNotified: true,
        },
      }),
    ]);
    expect(requestsTo(fetchMock, EVENTS)[0]?.[1]?.headers).toMatchObject({ 'x-api-key': API_KEY });
    expect(instances.state.row?.lastEventSentAt).toBeInstanceOf(Date);
  });

  it('drops an event Hydra Connect refuses or never receives, without failing the emitter or retrying', async () => {
    const fetchMock = stubHydraConnect({ [EVENTS]: [{ status: 503 }, new Error('connection refused')] });
    const { sender, fire, instances } = build();
    sender.onApplicationBootstrap();

    await expect(fire('provision.failed', provisionFailed)).resolves.toBeUndefined();
    await expect(fire('provision.failed', provisionFailed)).resolves.toBeUndefined();

    expect(requestsTo(fetchMock, EVENTS)).toHaveLength(2);
    expect(instances.state.row?.lastEventSentAt).toBeNull();
  });

  it('drops events before the hub has registered', async () => {
    const fetchMock = stubHydraConnect({});
    const { sender, fire } = build(null);
    sender.onApplicationBootstrap();

    await fire('provision.failed', provisionFailed);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
