import { PLUGIN_EVENT_BUS } from '@hydrahost/plugin-sdk';
import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import type { CreateDeviceDiagnosticsRequest } from '@repo/api-client';
import { DeviceStatus, DeviceTokenContext, ServerLifecycleStatus, ServerPowerStatus } from '@repo/database';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { createDeviceTelemetrySyncMock } from '@repo/lifecycle/testing';
import { ContextService } from 'src/common/context/context.service';
import { DeviceTokensService } from 'src/device-tokens/device-tokens.service';
import { currentPowerChangeSource } from 'src/devices/device-status-effects/power-change-source';
import { LifecycleInboundService } from 'src/lifecycle/inbound/lifecycle-inbound.service';
import { DeviceRecordPublisher } from 'src/zctrl/device-record/device-record-publisher.service';
import { JobLogWriterService } from 'src/zctrl/job-logs/job-log-writer.service';
import { ZctrlInventoryCollectionService } from 'src/zctrl/lifecycle/inventory-collection.service';
import { QualifyOrchestrationService } from 'src/zctrl/lifecycle/qualify-orchestration.service';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { PhoneHomeRepository } from '../phone-home.repository';
import { PhoneHomeService } from '../phone-home.service';
import { DeviceAggregate } from '../phone-home.types';

const { counterAdd } = vi.hoisted(() => ({ counterAdd: vi.fn() }));
vi.mock('@repo/telemetry', () => ({
  getTelemetryMeter: () => ({
    createCounter: (name: string) => ({
      add: (value: number, attributes?: Record<string, unknown>) => counterAdd(name, value, attributes),
    }),
  }),
  getBullMqTelemetry: () => undefined,
  emitTelemetryLog: vi.fn(),
}));

function makeDevice(overrides: Partial<DeviceAggregate> = {}): DeviceAggregate {
  return {
    id: 'device-uuid-100',
    name: 'gpu-node-1',
    status: DeviceStatus.ACTIVE,
    server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONED },
    zoneId: 'zone-abc',
    supplier: { id: 'supplier-uuid' },
    ...overrides,
  } as DeviceAggregate;
}

describe('PhoneHomeService', () => {
  let service: PhoneHomeService;
  let repo: {
    getDeviceByUuid: Mock;
    updateDevice: Mock;
    hasActiveDeployment: Mock;
    createDeviceDiagnostics: Mock;
    findActivePlanIdForDevice: Mock;
    getDeploymentFailureContext: Mock;
  };
  let qualifyOrchestration: { handleDeviceProvisioned: Mock };
  let zctrlInventoryCollection: { startInventoryCollection: Mock };
  let contextService: { deviceIdentity?: { context: DeviceTokenContext; tokenId?: string } };
  let deviceTokens: { hasOtherPendingDeploymentOsToken: Mock };
  let jobLogWriter: { write: Mock };
  let writeForDevice: Mock;
  let loggerWarn: Mock;
  let eventBus: { emit: Mock; on: Mock; off: Mock };
  let hhEnv: string;
  let constructionAdds: unknown[][];

  beforeEach(async () => {
    counterAdd.mockClear();
    hhEnv = 'local';
    repo = {
      getDeviceByUuid: vi.fn(),
      updateDevice: vi.fn().mockResolvedValue({ transitioned: false }),
      hasActiveDeployment: vi.fn().mockResolvedValue(false),
      createDeviceDiagnostics: vi.fn(),
      findActivePlanIdForDevice: vi.fn().mockResolvedValue(null),
      getDeploymentFailureContext: vi.fn().mockResolvedValue({
        id: 'dep-1',
        customerId: 'org-1',
        baseLayer: { name: 'Ubuntu 24.04' },
        deployer: { email: 'ada@example.com', firstName: 'Ada', lastName: 'Lovelace' },
      }),
    };

    eventBus = { emit: vi.fn(), on: vi.fn().mockReturnValue(() => {}), off: vi.fn() };
    await compileService();
  });

  async function compileService() {
    qualifyOrchestration = {
      handleDeviceProvisioned: vi.fn().mockResolvedValue(undefined),
    };

    zctrlInventoryCollection = {
      startInventoryCollection: vi.fn().mockResolvedValue({ jobId: 'inventory-cron-device-uuid-100' }),
    };
    contextService = {};
    deviceTokens = { hasOtherPendingDeploymentOsToken: vi.fn().mockResolvedValue(false) };
    jobLogWriter = { write: vi.fn() };
    writeForDevice = vi.fn().mockResolvedValue({ written: true });
    loggerWarn = vi.fn();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        {
          provide: DeviceTelemetrySync,
          useValue: createDeviceTelemetrySyncMock(),
        },
        PhoneHomeService,
        { provide: PhoneHomeRepository, useValue: repo },
        { provide: QualifyOrchestrationService, useValue: qualifyOrchestration },
        { provide: ZctrlInventoryCollectionService, useValue: zctrlInventoryCollection },
        { provide: LifecycleInboundService, useValue: { applyPhoneHome: vi.fn() } },
        { provide: ContextService, useValue: contextService },
        { provide: JobLogWriterService, useValue: jobLogWriter },
        { provide: DeviceTokensService, useValue: deviceTokens },
        { provide: ConfigService, useValue: { get: vi.fn((key: string) => (key === 'HH_ENV' ? hhEnv : undefined)) } },
        { provide: PLUGIN_EVENT_BUS, useValue: eventBus },
        {
          provide: DeviceRecordPublisher,
          useValue: Object.assign(Object.create(DeviceRecordPublisher.prototype), { writeForDevice }),
        },
        {
          provide: 'LoggerServicePhoneHomeService',
          useValue: {
            log: vi.fn(),
            warn: loggerWarn,
            error: vi.fn(),
            debug: vi.fn(),
            verbose: vi.fn(),
            setContext: vi.fn().mockReturnThis(),
          },
        },
      ],
    }).compile();

    service = module.get(PhoneHomeService);
    constructionAdds = counterAdd.mock.calls.map((call) => [...call]);
    counterAdd.mockClear();
  }

  const deviceId = 'device-uuid-100';

  describe('createDeviceDiagnostics', () => {
    it('throws NotFoundException when the device does not exist', async () => {
      repo.getDeviceByUuid.mockResolvedValue(null);

      await expect(
        service.createDeviceDiagnostics('missing-device', { type: 'Health', data: {} }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(repo.createDeviceDiagnostics).not.toHaveBeenCalled();
    });

    it('delegates to the repository when the device exists', async () => {
      repo.getDeviceByUuid.mockResolvedValue(makeDevice());
      repo.createDeviceDiagnostics.mockResolvedValue({ id: 'diag-1' });

      const dto: CreateDeviceDiagnosticsRequest = { type: 'Health', data: { errors: 2 } };
      const result = await service.createDeviceDiagnostics('device-uuid-100', dto);

      expect(repo.createDeviceDiagnostics).toHaveBeenCalledWith('device-uuid-100', dto);
      expect(result).toEqual({ id: 'diag-1' });
    });

    it('emits device.diagnostics.failed in prod when errors are present', async () => {
      hhEnv = 'prod';
      await compileService();
      repo.getDeviceByUuid.mockResolvedValue(makeDevice());
      repo.createDeviceDiagnostics.mockResolvedValue({ id: 'diag-1', deploymentId: 'dep-1' });

      const dto: CreateDeviceDiagnosticsRequest = {
        type: 'Gpu',
        data: { errors: ['nvlink down', 'ecc errors'] },
      };
      await service.createDeviceDiagnostics('device-uuid-100', dto);

      expect(eventBus.emit).toHaveBeenCalledWith('device.diagnostics.failed', {
        deviceId: 'device-uuid-100',
        deviceName: 'gpu-node-1',
        episodeKey: 'diag-1',
        type: 'Gpu',
        errors: ['nvlink down', 'ecc errors'],
        deployment: {
          id: 'dep-1',
          customerOrganizationId: 'org-1',
          operatingSystemName: 'Ubuntu 24.04',
          deployer: { email: 'ada@example.com', firstName: 'Ada', lastName: 'Lovelace' },
        },
        device: null,
      });
    });

    it('carries null deployer names through when the deployer never set them', async () => {
      hhEnv = 'prod';
      await compileService();
      repo.getDeviceByUuid.mockResolvedValue(makeDevice());
      repo.createDeviceDiagnostics.mockResolvedValue({ id: 'diag-1', deploymentId: 'dep-1' });
      repo.getDeploymentFailureContext.mockResolvedValue({
        id: 'dep-1',
        customerId: 'org-1',
        baseLayer: null,
        deployer: { email: 'nameless@example.com', firstName: null, lastName: null },
      });

      await service.createDeviceDiagnostics('device-uuid-100', { type: 'Gpu', data: { errors: ['ecc'] } });

      expect(eventBus.emit).toHaveBeenCalledWith(
        'device.diagnostics.failed',
        expect.objectContaining({
          deployment: {
            id: 'dep-1',
            customerOrganizationId: 'org-1',
            operatingSystemName: null,
            deployer: { email: 'nameless@example.com', firstName: null, lastName: null },
          },
        }),
      );
    });

    it('caps errors at five entries and 200 chars each', async () => {
      hhEnv = 'prod';
      await compileService();
      repo.getDeviceByUuid.mockResolvedValue(makeDevice());
      repo.createDeviceDiagnostics.mockResolvedValue({ id: 'diag-1', deploymentId: 'dep-1' });

      const dto: CreateDeviceDiagnosticsRequest = {
        type: 'Gpu',
        data: { errors: ['y'.repeat(500), 'a', 'b', 'c', 'd', 'e', 'f'] },
      };
      await service.createDeviceDiagnostics('device-uuid-100', dto);

      const payload = eventBus.emit.mock.calls[0][1];
      expect(payload.errors).toHaveLength(5);
      expect(payload.errors[0]).toHaveLength(200);
    });

    it('does not emit when the errors array is empty', async () => {
      hhEnv = 'prod';
      await compileService();
      repo.getDeviceByUuid.mockResolvedValue(makeDevice());
      repo.createDeviceDiagnostics.mockResolvedValue({ id: 'diag-1', deploymentId: 'dep-1' });

      await service.createDeviceDiagnostics('device-uuid-100', { type: 'Gpu', data: { errors: [] } });

      expect(eventBus.emit).not.toHaveBeenCalled();
    });

    it('does not emit outside prod', async () => {
      repo.getDeviceByUuid.mockResolvedValue(makeDevice());
      repo.createDeviceDiagnostics.mockResolvedValue({ id: 'diag-1', deploymentId: 'dep-1' });

      await service.createDeviceDiagnostics('device-uuid-100', {
        type: 'Gpu',
        data: { errors: ['boom'] },
      });

      expect(eventBus.emit).not.toHaveBeenCalled();
    });
  });

  describe('phone-home always sets powerStatus to On', () => {
    it('always reports On (device is physically running) on the power push', async () => {
      const device = makeDevice();
      repo.getDeviceByUuid.mockResolvedValue(device);

      await service.execute(deviceId);

      expect(repo.updateDevice).toHaveBeenCalledWith(device.id, expect.any(String), ServerPowerStatus.On);
    });

    it('attributes the power write to phone_home', async () => {
      repo.getDeviceByUuid.mockResolvedValue(makeDevice());
      let source: string | undefined;
      repo.updateDevice.mockImplementation(async () => {
        source = currentPowerChangeSource();
        return { transitioned: false };
      });

      await service.execute(deviceId);

      expect(source).toBe('phone_home');
    });
  });

  describe('device_record republish', () => {
    it('republishes the device_record after the provisioning → provisioned status write', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
      repo.getDeviceByUuid.mockResolvedValue(device);

      await service.execute(deviceId);

      expect(writeForDevice).toHaveBeenCalledExactlyOnceWith(device.id, { requestId: undefined });
      expect(writeForDevice.mock.invocationCallOrder[0]).toBeGreaterThan(repo.updateDevice.mock.invocationCallOrder[0]);
    });

    it('republishes even when the status write did not flip the lifecycle status', async () => {
      repo.getDeviceByUuid.mockResolvedValue(makeDevice());

      await service.execute(deviceId);

      expect(repo.updateDevice).toHaveResolvedWith({ transitioned: false });
      expect(writeForDevice).toHaveBeenCalledOnce();
    });

    it('only warns when the republish fails, and still runs the provisioned orchestration', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
      repo.getDeviceByUuid.mockResolvedValue(device);
      writeForDevice.mockRejectedValue(new Error('redis down'));

      await expect(service.execute(deviceId)).resolves.toEqual({ deviceId });

      expect(loggerWarn).toHaveBeenCalledWith(expect.stringContaining('Failed to republish device_record'), undefined);
      expect(qualifyOrchestration.handleDeviceProvisioned).toHaveBeenCalledWith(device.id);
    });

    it('skips the republish for a zoneless device, which can never publish a device_record', async () => {
      repo.getDeviceByUuid.mockResolvedValue(makeDevice({ zoneId: null }));

      await expect(service.execute(deviceId)).resolves.toEqual({ deviceId });

      expect(writeForDevice).not.toHaveBeenCalled();
    });
  });

  describe('parseDeviceStatusUpdate', () => {
    it.each([
      [ServerLifecycleStatus.PROVISIONING, 'provisioned'],
      [ServerLifecycleStatus.DEPROVISIONING, 'failed'],
      [ServerLifecycleStatus.PROVISIONED, 'provisioned'],
      [ServerLifecycleStatus.INVENTORY, 'inventory'],
    ])('maps lifecycle %s → %s', async (lifecycleStatus, expectedStatus) => {
      const device = makeDevice({ server: { lifecycleStatus } });
      repo.getDeviceByUuid.mockResolvedValue(device);

      await service.execute(deviceId);

      expect(repo.updateDevice).toHaveBeenCalledWith(device.id, expectedStatus, ServerPowerStatus.On);
    });

    it('maps DEPROVISIONING + deployment OS token → failed', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.DEPROVISIONING } });
      repo.getDeviceByUuid.mockResolvedValue(device);
      contextService.deviceIdentity = { context: DeviceTokenContext.DEPLOYMENT_OS };

      await service.execute(deviceId);

      expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'failed', ServerPowerStatus.On);
    });

    it('maps DEPROVISIONING + legacy Transit auth → failed', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.DEPROVISIONING } });
      repo.getDeviceByUuid.mockResolvedValue(device);

      await service.execute(deviceId);

      expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'failed', ServerPowerStatus.On);
    });

    describe('OFFLINE → deployment lookup', () => {
      it('maps OFFLINE → provisioned when an active deployment exists', async () => {
        const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.OFFLINE } });
        repo.getDeviceByUuid.mockResolvedValue(device);
        repo.hasActiveDeployment.mockResolvedValue(true);

        await service.execute(deviceId);

        expect(repo.hasActiveDeployment).toHaveBeenCalledWith(device.id);
        expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'provisioned', ServerPowerStatus.On);
      });

      it('maps OFFLINE → inventory when no active deployment exists', async () => {
        const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.OFFLINE } });
        repo.getDeviceByUuid.mockResolvedValue(device);
        repo.hasActiveDeployment.mockResolvedValue(false);

        await service.execute(deviceId);

        expect(repo.hasActiveDeployment).toHaveBeenCalledWith(device.id);
        expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'inventory', ServerPowerStatus.On);
      });

      it('keeps OFFLINE as offline for Brokkr Live with an active deployment', async () => {
        const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.OFFLINE } });
        repo.getDeviceByUuid.mockResolvedValue(device);
        repo.hasActiveDeployment.mockResolvedValue(true);
        contextService.deviceIdentity = { context: DeviceTokenContext.BROKKR_LIVE };

        await service.execute(deviceId);

        expect(repo.hasActiveDeployment).toHaveBeenCalledWith(device.id);
        expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'offline', ServerPowerStatus.On);
        expect(qualifyOrchestration.handleDeviceProvisioned).not.toHaveBeenCalled();
      });

      it('keeps PROVISIONING as provisioning for Brokkr Live', async () => {
        const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
        repo.getDeviceByUuid.mockResolvedValue(device);
        contextService.deviceIdentity = { context: DeviceTokenContext.BROKKR_LIVE };

        await service.execute(deviceId);

        expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'provisioning', ServerPowerStatus.On);
        expect(qualifyOrchestration.handleDeviceProvisioned).not.toHaveBeenCalled();
      });
    });

    describe('superseded deployment OS token (a newer token is still PENDING)', () => {
      it('is liveness only while PROVISIONING: stays provisioning, no handleDeviceProvisioned', async () => {
        const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
        repo.getDeviceByUuid.mockResolvedValue(device);
        contextService.deviceIdentity = { context: DeviceTokenContext.DEPLOYMENT_OS, tokenId: 'installed-os-token' };
        deviceTokens.hasOtherPendingDeploymentOsToken.mockResolvedValue(true);

        await service.execute(deviceId);

        expect(deviceTokens.hasOtherPendingDeploymentOsToken).toHaveBeenCalledWith(device.id, 'installed-os-token');
        expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'provisioning', ServerPowerStatus.On);
        expect(qualifyOrchestration.handleDeviceProvisioned).not.toHaveBeenCalled();
      });

      it('completes the provision when the phoning token is the newest one', async () => {
        const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
        repo.getDeviceByUuid.mockResolvedValue(device);
        contextService.deviceIdentity = { context: DeviceTokenContext.DEPLOYMENT_OS, tokenId: 'new-os-token' };

        await service.execute(deviceId);

        expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'provisioned', ServerPowerStatus.On);
      });

      it('keeps the provisioned mapping for a legacy phone-home with no device token', async () => {
        const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
        repo.getDeviceByUuid.mockResolvedValue(device);
        deviceTokens.hasOtherPendingDeploymentOsToken.mockResolvedValue(true);

        await service.execute(deviceId, DeviceTokenContext.DEPLOYMENT_OS);

        expect(deviceTokens.hasOtherPendingDeploymentOsToken).not.toHaveBeenCalled();
        expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'provisioned', ServerPowerStatus.On);
      });

      it('ignores an ambient device token when the caller passes an explicit tokenContext', async () => {
        const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
        repo.getDeviceByUuid.mockResolvedValue(device);
        contextService.deviceIdentity = { context: DeviceTokenContext.DEPLOYMENT_OS, tokenId: 'installed-os-token' };
        deviceTokens.hasOtherPendingDeploymentOsToken.mockResolvedValue(true);

        await service.execute(deviceId, DeviceTokenContext.DEPLOYMENT_OS);

        expect(deviceTokens.hasOtherPendingDeploymentOsToken).not.toHaveBeenCalled();
        expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'provisioned', ServerPowerStatus.On);
        expect(qualifyOrchestration.handleDeviceProvisioned).toHaveBeenCalledWith(device.id);
      });

      it('uses the normal mapping outside PROVISIONING (OFFLINE with a deployment → provisioned)', async () => {
        const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.OFFLINE } });
        repo.getDeviceByUuid.mockResolvedValue(device);
        repo.hasActiveDeployment.mockResolvedValue(true);
        contextService.deviceIdentity = { context: DeviceTokenContext.DEPLOYMENT_OS, tokenId: 'installed-os-token' };
        deviceTokens.hasOtherPendingDeploymentOsToken.mockResolvedValue(true);

        await service.execute(deviceId);

        expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'provisioned', ServerPowerStatus.On);
      });
    });

    describe('no Server row → never offline (a phone-home means the host is up)', () => {
      it('maps a missing Server row → provisioned when an active deployment exists', async () => {
        const device = makeDevice({ server: null });
        repo.getDeviceByUuid.mockResolvedValue(device);
        repo.hasActiveDeployment.mockResolvedValue(true);

        await service.execute(deviceId);

        expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'provisioned', ServerPowerStatus.On);
      });

      it('maps a missing Server row → inventory when no active deployment exists', async () => {
        const device = makeDevice({ server: null });
        repo.getDeviceByUuid.mockResolvedValue(device);
        repo.hasActiveDeployment.mockResolvedValue(false);

        await service.execute(deviceId);

        expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'inventory', ServerPowerStatus.On);
      });
    });
  });

  describe('triggers qualify orchestration on provisioned', () => {
    it('calls handleDeviceProvisioned when status transitions to provisioned', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
      repo.getDeviceByUuid.mockResolvedValue(device);

      await service.execute(deviceId);

      expect(qualifyOrchestration.handleDeviceProvisioned).toHaveBeenCalledWith(device.id);
    });

    it('does not call handleDeviceProvisioned when status stays as-is (non-provisioned)', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.INVENTORY } });
      repo.getDeviceByUuid.mockResolvedValue(device);

      await service.execute(deviceId);

      expect(qualifyOrchestration.handleDeviceProvisioned).not.toHaveBeenCalled();
    });
  });

  describe('validation', () => {
    it('throws NotFoundException when device does not exist', async () => {
      repo.getDeviceByUuid.mockResolvedValue(null);

      await expect(service.execute(deviceId)).rejects.toThrow(NotFoundException);
    });
  });

  describe('domain metrics', () => {
    it('records the processed counter and the lifecycle transition after the status write', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
      repo.getDeviceByUuid.mockResolvedValue(device);
      repo.updateDevice.mockResolvedValue({ transitioned: true });
      contextService.deviceIdentity = { context: DeviceTokenContext.DEPLOYMENT_OS };

      await service.execute(deviceId);

      expect(counterAdd).toHaveBeenCalledWith('brokkr.phone_home.processed', 1, {
        token_context: DeviceTokenContext.DEPLOYMENT_OS,
        resulting_status: 'provisioned',
      });
      expect(counterAdd).toHaveBeenCalledWith('brokkr.device_lifecycle.transitions', 1, {
        to_status: ServerLifecycleStatus.PROVISIONED,
        source: 'phone_home',
      });
    });

    it('labels token_context unknown when no device identity is on the context', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.INVENTORY } });
      repo.getDeviceByUuid.mockResolvedValue(device);

      await service.execute(deviceId);

      expect(counterAdd).toHaveBeenCalledWith('brokkr.phone_home.processed', 1, {
        token_context: 'unknown',
        resulting_status: 'inventory',
      });
    });

    it('uses an explicit tokenContext for routing and the metric when no device identity is on the context', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
      repo.getDeviceByUuid.mockResolvedValue(device);

      await service.execute(deviceId, DeviceTokenContext.DEPLOYMENT_OS);

      expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'provisioned', ServerPowerStatus.On);
      expect(counterAdd).toHaveBeenCalledWith('brokkr.phone_home.processed', 1, {
        token_context: DeviceTokenContext.DEPLOYMENT_OS,
        resulting_status: 'provisioned',
      });
    });

    it('prefers an explicit tokenContext over the device identity on the context', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
      repo.getDeviceByUuid.mockResolvedValue(device);
      contextService.deviceIdentity = { context: DeviceTokenContext.BROKKR_LIVE };

      await service.execute(deviceId, DeviceTokenContext.DEPLOYMENT_OS);

      expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'provisioned', ServerPowerStatus.On);
      expect(counterAdd).toHaveBeenCalledWith('brokkr.phone_home.processed', 1, {
        token_context: DeviceTokenContext.DEPLOYMENT_OS,
        resulting_status: 'provisioned',
      });
    });

    it('does not count a same-status re-write as a transition', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.FAILED } });
      repo.getDeviceByUuid.mockResolvedValue(device);
      repo.updateDevice.mockResolvedValue({ transitioned: false });

      await service.execute(deviceId);

      expect(counterAdd).not.toHaveBeenCalledWith('brokkr.device_lifecycle.transitions', 1, expect.anything());
      expect(counterAdd).toHaveBeenCalledWith('brokkr.phone_home.processed', 1, {
        token_context: 'unknown',
        resulting_status: 'failed',
      });
    });

    it('counts a first-write transition when the device has no Server row yet (null server → provisioned)', async () => {
      const device = makeDevice({ server: null });
      repo.getDeviceByUuid.mockResolvedValue(device);
      repo.hasActiveDeployment.mockResolvedValue(true);
      repo.updateDevice.mockResolvedValue({ transitioned: true });

      await service.execute(deviceId);

      expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'provisioned', ServerPowerStatus.On);
      expect(counterAdd).toHaveBeenCalledWith('brokkr.device_lifecycle.transitions', 1, {
        to_status: ServerLifecycleStatus.PROVISIONED,
        source: 'phone_home',
      });
    });

    it('counts a DEPROVISIONING → FAILED transition (deployed OS booted again during wipe)', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.DEPROVISIONING } });
      repo.getDeviceByUuid.mockResolvedValue(device);
      repo.updateDevice.mockResolvedValue({ transitioned: true });
      contextService.deviceIdentity = { context: DeviceTokenContext.DEPLOYMENT_OS };

      await service.execute(deviceId);

      expect(repo.updateDevice).toHaveBeenCalledWith(device.id, 'failed', ServerPowerStatus.On);
      expect(counterAdd).toHaveBeenCalledWith('brokkr.device_lifecycle.transitions', 1, {
        to_status: ServerLifecycleStatus.FAILED,
        source: 'phone_home',
      });
    });

    it('pre-registers the FAILED series at zero so alert rate()/increase() sees the first failure', () => {
      expect(constructionAdds).toContainEqual([
        'brokkr.device_lifecycle.transitions',
        0,
        { to_status: ServerLifecycleStatus.FAILED, source: 'phone_home' },
      ]);
    });

    it('records nothing when the status write fails', async () => {
      const device = makeDevice();
      repo.getDeviceByUuid.mockResolvedValue(device);
      repo.updateDevice.mockRejectedValue(new Error('db down'));

      await expect(service.execute(deviceId)).rejects.toThrow('db down');

      expect(counterAdd).not.toHaveBeenCalled();
    });
  });

  describe('job log attribution', () => {
    it('writes the phone-home line to the active lifecycle plan log stream', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
      repo.getDeviceByUuid.mockResolvedValue(device);
      repo.findActivePlanIdForDevice.mockResolvedValue('plan-42');
      contextService.deviceIdentity = { context: DeviceTokenContext.DEPLOYMENT_OS };

      await service.execute(deviceId);

      expect(repo.findActivePlanIdForDevice).toHaveBeenCalledExactlyOnceWith(device.id);
      expect(jobLogWriter.write).toHaveBeenCalledExactlyOnceWith(
        'zone-abc',
        'plan-42',
        'info',
        `Phone-home from device ${device.id}: lifecycle status provisioned (token context ${DeviceTokenContext.DEPLOYMENT_OS})`,
        'PhoneHomeService',
      );
    });

    it('skips the log write when the device has no in-flight lifecycle plan', async () => {
      repo.getDeviceByUuid.mockResolvedValue(makeDevice());

      await service.execute(deviceId);

      expect(repo.findActivePlanIdForDevice).toHaveBeenCalledExactlyOnceWith(deviceId);
      expect(jobLogWriter.write).not.toHaveBeenCalled();
    });

    it('skips the plan lookup when the device has no zoneId', async () => {
      repo.getDeviceByUuid.mockResolvedValue(makeDevice({ zoneId: null }));

      await service.execute(deviceId);

      expect(repo.findActivePlanIdForDevice).not.toHaveBeenCalled();
      expect(jobLogWriter.write).not.toHaveBeenCalled();
    });

    it('still runs lifecycle orchestration when the plan lookup fails', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
      repo.getDeviceByUuid.mockResolvedValue(device);
      repo.findActivePlanIdForDevice.mockRejectedValue(new Error('db down'));
      contextService.deviceIdentity = { context: DeviceTokenContext.DEPLOYMENT_OS };

      await expect(service.execute(deviceId)).resolves.toEqual({ deviceId });

      expect(jobLogWriter.write).not.toHaveBeenCalled();
      expect(qualifyOrchestration.handleDeviceProvisioned).toHaveBeenCalledExactlyOnceWith(device.id);
    });

    it('still runs lifecycle orchestration when the log write fails', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING } });
      repo.getDeviceByUuid.mockResolvedValue(device);
      repo.findActivePlanIdForDevice.mockResolvedValue('plan-42');
      jobLogWriter.write.mockRejectedValue(new Error('redis down'));
      contextService.deviceIdentity = { context: DeviceTokenContext.DEPLOYMENT_OS };

      await expect(service.execute(deviceId)).resolves.toEqual({ deviceId });

      expect(qualifyOrchestration.handleDeviceProvisioned).toHaveBeenCalledExactlyOnceWith(device.id);
    });
  });

  describe('maybeEnqueueDiscovery', () => {
    it.each([
      [ServerLifecycleStatus.PROVISIONED],
      [ServerLifecycleStatus.DEPROVISIONING],
      [ServerLifecycleStatus.PROVISIONING],
    ])('does not enqueue when lifecycle is %s', async (lifecycleStatus) => {
      const device = makeDevice({ server: { lifecycleStatus } });
      repo.getDeviceByUuid.mockResolvedValue(device);

      await service.execute(deviceId);

      expect(zctrlInventoryCollection.startInventoryCollection).not.toHaveBeenCalled();
    });

    it('enqueues inventory_collection when OFFLINE → inventory (no active deployment)', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.OFFLINE } });
      repo.getDeviceByUuid.mockResolvedValue(device);
      repo.hasActiveDeployment.mockResolvedValue(false);

      await service.execute(deviceId);

      expect(zctrlInventoryCollection.startInventoryCollection).toHaveBeenCalledTimes(1);
    });

    it('does not enqueue when OFFLINE → provisioned (active deployment exists)', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.OFFLINE } });
      repo.getDeviceByUuid.mockResolvedValue(device);
      repo.hasActiveDeployment.mockResolvedValue(true);

      await service.execute(deviceId);

      expect(zctrlInventoryCollection.startInventoryCollection).not.toHaveBeenCalled();
    });

    it('enqueues inventory_collection when status is inventory', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.INVENTORY } });
      repo.getDeviceByUuid.mockResolvedValue(device);

      await service.execute(deviceId);

      expect(zctrlInventoryCollection.startInventoryCollection).toHaveBeenCalledExactlyOnceWith(
        device.id,
        'zone-abc',
        'phone-home',
      );
    });

    it('does not enqueue when device is in inventory but has no zoneId', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.INVENTORY }, zoneId: null });
      repo.getDeviceByUuid.mockResolvedValue(device);

      await service.execute(deviceId);

      expect(zctrlInventoryCollection.startInventoryCollection).not.toHaveBeenCalled();
    });

    it('swallows enqueue errors without failing phone-home', async () => {
      const device = makeDevice({ server: { lifecycleStatus: ServerLifecycleStatus.INVENTORY } });
      repo.getDeviceByUuid.mockResolvedValue(device);
      zctrlInventoryCollection.startInventoryCollection.mockRejectedValue(new Error('redis down'));

      const result = await service.execute(deviceId);

      expect(result).toEqual({ deviceId });
    });
  });
});
