// Proves what a saved device change triggers: the telemetry refresh for core columns and the audit line for every change.
import { Test } from '@nestjs/testing';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { createDeviceTelemetrySyncMock } from '@repo/lifecycle/testing';
import { ContextService } from 'src/common/context/context.service';
import { createLoggerMock } from 'src/common/logger-test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeviceCoreUpdateEffects } from '../device-core-update-effects.service';

describe('DeviceCoreUpdateEffects', () => {
  const deviceTelemetrySync = createDeviceTelemetrySyncMock();
  const logger = createLoggerMock();
  let effects: DeviceCoreUpdateEffects;

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        DeviceCoreUpdateEffects,
        {
          provide: ContextService,
          useValue: {
            buildAuditPayload: () => ({ triggeredBy: 'user-1', triggeredByEmail: 'ops@example.com' }),
          },
        },
        { provide: DeviceTelemetrySync, useValue: deviceTelemetrySync },
        { provide: 'LoggerServiceDeviceCoreUpdateEffects', useValue: logger },
      ],
    }).compile();
    effects = module.get(DeviceCoreUpdateEffects);
  });

  it('does nothing when no field changed', () => {
    effects.applied({ deviceId: 'dev-1', fields: [], displayFields: [], previousZoneId: 'zone-1' });

    expect(deviceTelemetrySync.markDirty).not.toHaveBeenCalled();
    expect(logger.log).not.toHaveBeenCalled();
  });

  it('refreshes telemetry with the zone the device left on a zone move', () => {
    effects.applied({ deviceId: 'dev-1', fields: ['name', 'zoneId'], displayFields: [], previousZoneId: 'zone-1' });

    expect(deviceTelemetrySync.markDirty).toHaveBeenCalledExactlyOnceWith(['dev-1'], { previousZoneId: 'zone-1' });
  });

  it('refreshes telemetry without a previous zone when the zone is unchanged', () => {
    effects.applied({ deviceId: 'dev-1', fields: ['name'], displayFields: [], previousZoneId: 'zone-1' });

    expect(deviceTelemetrySync.markDirty).toHaveBeenCalledExactlyOnceWith(['dev-1'], { previousZoneId: null });
  });

  it('audits a display-only change without refreshing telemetry', () => {
    effects.applied({ deviceId: 'dev-1', fields: [], displayFields: ['nickname'], previousZoneId: 'zone-1' });

    expect(deviceTelemetrySync.markDirty).not.toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledExactlyOnceWith(
      'Device dev-1 updated: nickname | actor=ops@example.com (user-1)',
    );
  });

  it('names every changed field and the actor in the audit line', () => {
    effects.applied({
      deviceId: 'dev-1',
      fields: ['name', 'assetTag'],
      displayFields: ['description'],
      previousZoneId: 'zone-1',
    });

    expect(logger.log).toHaveBeenCalledExactlyOnceWith(
      'Device dev-1 updated: name, assetTag, description | actor=ops@example.com (user-1)',
    );
  });
});
