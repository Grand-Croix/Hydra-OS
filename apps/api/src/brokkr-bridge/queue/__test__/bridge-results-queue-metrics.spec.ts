import { Test, TestingModule } from '@nestjs/testing';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { createDeviceTelemetrySyncMock } from '@repo/lifecycle/testing';
import { REDIS_CLIENT, REDIS_CONFIG } from 'src/common/redis';
import { SealedEnvelopeService } from 'src/crypto/sealed-envelope.service';
import { DeviceSecretAuditService } from 'src/device-secret/device-secret-audit.service';
import { DeviceTestRunsService } from 'src/device-test-runs/device-test-runs.service';
import { DeviceTokensService } from 'src/device-tokens/device-tokens.service';
import { RedisPubSubService } from 'src/events/redis-pubsub.service';
import { LifecycleInboundService } from 'src/lifecycle/inbound/lifecycle-inbound.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { SanitizationReportService } from 'src/sanitization-reports/sanitization-report.service';
import { ZoneCryptoConfig } from 'src/zone-crypto/zone-crypto.config';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { DeviceRecordPublisher } from '../../device-record/device-record-publisher.service';
import { DiscoveryIngressService } from '../../discovery/discovery-ingress.service';
import { JobLogWriterService } from '../../job-logs/job-log-writer.service';
import { BridgeNetworkScanService } from '../../lifecycle/network-scan.service';
import { QualifyOrchestrationService } from '../../lifecycle/qualify-orchestration.service';
import { RenderRequestDispatcher } from '../../render-request/render-request-dispatcher.service';
import { BridgeResultsConsumer } from '../bridge-results.consumer';

type GaugeCallback = (observable: { observe: Mock }) => Promise<unknown>;

const { gaugeCallbacks, getJobCounts } = vi.hoisted(() => ({
  gaugeCallbacks: new Set<GaugeCallback>(),
  getJobCounts: vi.fn(),
}));
vi.mock('@repo/telemetry', () => ({
  getTelemetryMeter: () => ({
    createCounter: () => ({ add: vi.fn() }),
    createHistogram: () => ({ record: vi.fn() }),
    createObservableGauge: (name: string) => ({
      addCallback: (callback: GaugeCallback) => {
        if (name === 'brokkr.queue.jobs') gaugeCallbacks.add(callback);
      },
      removeCallback: (callback: GaugeCallback) => gaugeCallbacks.delete(callback),
    }),
  }),
  getBullMqTelemetry: () => undefined,
}));
vi.mock('bullmq', () => ({
  Queue: class {
    getJobCounts = getJobCounts;
    close = vi.fn();
  },
  Worker: class {
    on = vi.fn();
    close = vi.fn();
  },
  Job: class {},
}));

describe('BridgeResultsConsumer — brokkr.queue.jobs gauge for results:inbox', () => {
  let consumer: BridgeResultsConsumer;
  let loggerDebug: Mock;

  beforeEach(async () => {
    gaugeCallbacks.clear();
    getJobCounts.mockReset();
    loggerDebug = vi.fn();

    // A Nest-built provider, not `new`: the forwardRef constructor params make Nest assemble the instance
    // by Object.assign onto a placeholder, which is the path the gauge callback must survive.
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BridgeResultsConsumer,
        { provide: JobLogWriterService, useValue: { write: vi.fn() } },
        { provide: DeviceTelemetrySync, useValue: createDeviceTelemetrySyncMock() },
        { provide: SealedEnvelopeService, useValue: {} },
        { provide: PrismaClient, useValue: {} },
        { provide: REDIS_CONFIG, useValue: { host: 'localhost', port: 6379, maxRetriesPerRequest: null } },
        { provide: REDIS_CLIENT, useValue: {} },
        { provide: ZoneCryptoConfig, useValue: { privateKey: null } },
        { provide: DiscoveryIngressService, useValue: {} },
        { provide: BridgeNetworkScanService, useValue: {} },
        { provide: DeviceTestRunsService, useValue: {} },
        { provide: SanitizationReportService, useValue: {} },
        { provide: QualifyOrchestrationService, useValue: {} },
        { provide: RenderRequestDispatcher, useValue: {} },
        { provide: DeviceTokensService, useValue: {} },
        { provide: RedisPubSubService, useValue: {} },
        { provide: LifecycleInboundService, useValue: {} },
        { provide: DeviceRecordPublisher, useValue: {} },
        { provide: DeviceSecretAuditService, useValue: {} },
        {
          provide: 'LoggerServiceBridgeResultsConsumer',
          useValue: {
            log: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
            debug: loggerDebug,
            verbose: vi.fn(),
            setContext: vi.fn().mockReturnThis(),
          },
        },
      ],
    }).compile();

    consumer = module.get(BridgeResultsConsumer);
  });

  const collect = async () => {
    const observe = vi.fn();
    for (const callback of gaugeCallbacks) await callback({ observe });
    return observe;
  };

  it('observes the results inbox depth by state under queue=results:inbox once bootstrapped', async () => {
    getJobCounts.mockResolvedValue({ waiting: 3, active: 1, failed: 7, delayed: 0 });
    consumer.onApplicationBootstrap();

    const observe = await collect();

    expect(getJobCounts).toHaveBeenCalledExactlyOnceWith('waiting', 'active', 'failed', 'delayed');
    expect(observe).toHaveBeenCalledTimes(4);
    expect(observe).toHaveBeenCalledWith(3, { queue: 'results:inbox', state: 'waiting' });
    expect(observe).toHaveBeenCalledWith(1, { queue: 'results:inbox', state: 'active' });
    expect(observe).toHaveBeenCalledWith(7, { queue: 'results:inbox', state: 'failed' });
    expect(observe).toHaveBeenCalledWith(0, { queue: 'results:inbox', state: 'delayed' });
  });

  it('swallows a count read failure and logs it at debug', async () => {
    getJobCounts.mockRejectedValue(new Error('redis down'));
    consumer.onApplicationBootstrap();

    const observe = await collect();

    expect(observe).not.toHaveBeenCalled();
    expect(loggerDebug).toHaveBeenCalledWith(expect.stringContaining('redis down'));
  });

  it('unregisters the callback on module destroy', async () => {
    consumer.onApplicationBootstrap();
    expect(gaugeCallbacks.size).toBe(1);

    await consumer.onModuleDestroy();

    expect(gaugeCallbacks.size).toBe(0);
  });
});
