import { Test } from '@nestjs/testing';
import { createLoggerMock } from 'src/common/logger-test-utils';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { REDIS_CLIENT } from '../../common/redis';
import { BridgeAlertingService } from '../bridge-alerting.service';
import { HeartbeatMonitorService } from '../heartbeat-monitor.service';
import { HEARTBEAT_OBSERVATION_GAP_MS } from '../heartbeat-monitor.types';
import { ZoneAlertingService } from '../zone-alerting.service';
import { ZoneFlapAlertingService } from '../zone-flap-alerting.service';

const BASE_NOW = new Date('2026-09-30T12:00:00.000Z');

const registration = {
  instance_id: 'bridge-1',
  is_leader: 'True',
  netbird_ip: '100.64.0.1',
  brokkr_worker_version: '1.4.2',
  brokkr_live_version: '26.04',
  os_image_version: 'img-1',
};

const observedState = {
  zoneId: 'zone-a',
  instanceId: 'bridge-1',
  isLeader: true,
  netbirdIp: '100.64.0.1',
  brokkrWorkerVersion: '1.4.2',
  brokkrLiveVersion: '26.04',
  osImageVersion: 'img-1',
};

describe('HeartbeatMonitorService — heartbeat observations', () => {
  let service: HeartbeatMonitorService;
  let findFirst: Mock;
  let create: Mock;
  let update: Mock;

  function priorRow(overrides: Partial<typeof observedState> & { ageMs?: number } = {}) {
    const { ageMs = 60_000, ...state } = overrides;
    const lastSeenAt = new Date(BASE_NOW.getTime() - ageMs);
    return {
      id: 'hb-1',
      ...observedState,
      ...state,
      firstSeenAt: new Date(lastSeenAt.getTime() - 3_600_000),
      lastSeenAt,
    };
  }

  beforeEach(async () => {
    vi.useFakeTimers({ now: BASE_NOW, toFake: ['Date'] });
    findFirst = vi.fn();
    create = vi.fn().mockResolvedValue({});
    update = vi.fn().mockResolvedValue({});

    const module = await Test.createTestingModule({
      providers: [
        HeartbeatMonitorService,
        {
          provide: PrismaClient,
          useValue: {
            zone: { findMany: vi.fn().mockResolvedValue([{ id: 'zone-a', name: 'A' }]) },
            zoneStatus: {
              findMany: vi.fn().mockResolvedValue([]),
              upsert: vi.fn().mockResolvedValue({}),
              update: vi.fn().mockResolvedValue({}),
            },
            bridgeHeartbeat: { findFirst, create, update },
          },
        },
        {
          provide: REDIS_CLIENT,
          useValue: {
            scan: vi.fn().mockResolvedValue(['0', ['zone-a:bridge:instance:bridge-1']]),
            hgetall: vi.fn().mockResolvedValue(registration),
          },
        },
        { provide: ZoneAlertingService, useValue: { sendZoneOfflineAlert: vi.fn() } },
        { provide: ZoneFlapAlertingService, useValue: { checkAndAlertIfFlapping: vi.fn().mockResolvedValue(false) } },
        { provide: BridgeAlertingService, useValue: { reconcileBridgePresence: vi.fn().mockResolvedValue(undefined) } },
        { provide: 'LoggerServiceHeartbeatMonitorService', useValue: createLoggerMock() },
      ],
    }).compile();

    service = module.get(HeartbeatMonitorService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('extends the newest row when the bridge state is unchanged', async () => {
    findFirst.mockResolvedValue(priorRow());

    await service.checkBridgePresence();

    expect(findFirst).toHaveBeenCalledExactlyOnceWith({
      where: { instanceId: 'bridge-1' },
      orderBy: { lastSeenAt: 'desc' },
    });
    expect(update).toHaveBeenCalledExactlyOnceWith({ where: { id: 'hb-1' }, data: { lastSeenAt: expect.any(Date) } });
    expect(create).not.toHaveBeenCalled();
  });

  it('opens a new row when a reported version changes', async () => {
    findFirst.mockResolvedValue(priorRow({ brokkrWorkerVersion: '1.4.1' }));

    await service.checkBridgePresence();

    expect(update).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledExactlyOnceWith({
      data: { ...observedState, firstSeenAt: expect.any(Date), lastSeenAt: expect.any(Date) },
    });
  });

  it('opens a new row when the newest row is older than the observation gap', async () => {
    findFirst.mockResolvedValue(priorRow({ ageMs: HEARTBEAT_OBSERVATION_GAP_MS + 60_000 }));

    await service.checkBridgePresence();

    expect(update).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledOnce();
  });

  it('opens a row starting and ending now when the bridge has no prior heartbeat', async () => {
    findFirst.mockResolvedValue(null);

    await service.checkBridgePresence();

    expect(update).not.toHaveBeenCalled();
    const [{ data }] = create.mock.calls[0];
    expect(data).toEqual({ ...observedState, firstSeenAt: expect.any(Date), lastSeenAt: expect.any(Date) });
    expect(data.firstSeenAt).toBe(data.lastSeenAt);
  });
});
