import { describe, expect, it } from 'vitest';
import { baremetalRoutes } from '../../contract/baremetal';
import { cduRoutes } from '../../contract/cdus';
import { dcimZctrlsRoutes } from '../../contract/dcim-zctrls';
import { patchPanelRoutes } from '../../contract/patch-panels';
import { pduRoutes } from '../../contract/pdus';
import { rackBrushRoutes } from '../../contract/rack-brushes';
import { routerRoutes } from '../../contract/routers';
import { switchRoutes } from '../../contract/switches';
import { UpdateZoneControllerRequestSchema } from '../dcim-zctrls';
import { DeviceCoreUpdateSchema } from '../device-core';
import { UpdateSwitchRequestSchema } from '../switches';

const UUID = '00000000-0000-4000-8000-000000000001';

describe('DeviceCoreUpdateSchema identifiers', () => {
  it.each(['systemSerial', 'chassisSerial', 'assetTag'] as const)('trims %s and clears it on blank', (field) => {
    expect(DeviceCoreUpdateSchema.parse({ [field]: ' SN-1 ' })[field]).toBe('SN-1');
    expect(DeviceCoreUpdateSchema.parse({ [field]: '' })[field]).toBeNull();
    expect(DeviceCoreUpdateSchema.parse({ [field]: '   ' })[field]).toBeNull();
    expect(DeviceCoreUpdateSchema.parse({ [field]: null })[field]).toBeNull();
    expect(DeviceCoreUpdateSchema.parse({})[field]).toBeUndefined();
  });

  it.each(['systemSerial', 'chassisSerial', 'assetTag'] as const)('rejects a %s over 255 characters', (field) => {
    expect(DeviceCoreUpdateSchema.safeParse({ [field]: 'x'.repeat(255) }).success).toBe(true);
    expect(DeviceCoreUpdateSchema.safeParse({ [field]: 'x'.repeat(256) }).success).toBe(false);
  });
});

describe('DeviceCoreUpdateSchema bounds', () => {
  it('accepts a 1–100 character name and rejects a blank or longer one', () => {
    expect(DeviceCoreUpdateSchema.parse({ name: ' SW-1 ' }).name).toBe('SW-1');
    expect(DeviceCoreUpdateSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(DeviceCoreUpdateSchema.safeParse({ name: 'x'.repeat(100) }).success).toBe(true);
    expect(DeviceCoreUpdateSchema.safeParse({ name: 'x'.repeat(101) }).success).toBe(false);
  });

  it('accepts null to clear the nickname and rejects a blank one', () => {
    expect(DeviceCoreUpdateSchema.parse({ nickname: null }).nickname).toBeNull();
    expect(DeviceCoreUpdateSchema.safeParse({ nickname: '  ' }).success).toBe(false);
  });

  it('requires UUIDs for the device model and zone, and null clears the model', () => {
    expect(DeviceCoreUpdateSchema.parse({ deviceModelId: null }).deviceModelId).toBeNull();
    expect(DeviceCoreUpdateSchema.safeParse({ deviceModelId: 'model-1' }).success).toBe(false);
    expect(DeviceCoreUpdateSchema.safeParse({ zoneId: 'zone-1' }).success).toBe(false);
    expect(DeviceCoreUpdateSchema.safeParse({ zoneId: null }).success).toBe(false);
    expect(DeviceCoreUpdateSchema.parse({ zoneId: UUID }).zoneId).toBe(UUID);
  });

  it('rejects an unknown status', () => {
    expect(DeviceCoreUpdateSchema.safeParse({ status: 'ACTIVE' }).success).toBe(true);
    expect(DeviceCoreUpdateSchema.safeParse({ status: 'BROKEN' }).success).toBe(false);
  });
});

describe('UpdateZoneControllerRequestSchema', () => {
  it('drops a zone move, which a role update still accepts', () => {
    expect(UpdateZoneControllerRequestSchema.parse({ zoneId: UUID })).not.toHaveProperty('zoneId');
    expect(UpdateSwitchRequestSchema.parse({ zoneId: UUID }).zoneId).toBe(UUID);
  });

  it('drops a rename, which a role update still accepts', () => {
    expect(UpdateZoneControllerRequestSchema.parse({ name: 'zctrl-02' })).not.toHaveProperty('name');
    expect(UpdateSwitchRequestSchema.parse({ name: 'switch-02' }).name).toBe('switch-02');
  });
});

describe('the device update routes', () => {
  it('updates a zone controller with PATCH /zctrls/:zctrlId and the zone controller schema as its body', () => {
    expect(dcimZctrlsRoutes.updateZctrl.method).toBe('PATCH');
    expect(dcimZctrlsRoutes.updateZctrl.path).toBe('/zctrls/:zctrlId');
    expect(dcimZctrlsRoutes.updateZctrl.body).toBe(UpdateZoneControllerRequestSchema);
  });

  it.each([
    ['updateServerInfo', baremetalRoutes.updateServerInfo],
    ['updateSwitch', switchRoutes.updateSwitch],
    ['updateRouter', routerRoutes.updateRouter],
    ['updatePdu', pduRoutes.updatePdu],
    ['updateCdu', cduRoutes.updateCdu],
    ['updatePatchPanel', patchPanelRoutes.updatePatchPanel],
    ['updateRackBrush', rackBrushRoutes.updateRackBrush],
    ['updateZctrl', dcimZctrlsRoutes.updateZctrl],
  ])('%s declares 409 for a serial or asset tag another device holds', (_name, route) => {
    const conflict = { statusCode: 409, message: 'Another device already has this asset tag' };
    expect(route.responses[409].safeParse(conflict).success).toBe(true);
  });
});
