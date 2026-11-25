import { describe, expect, it } from 'vitest';
import { deviceCoreFormValues, deviceCoreUpdateBody } from '../device-core-form';

const device = {
  name: 'SW-1',
  nickname: null,
  systemSerial: 'SN-1',
  chassisSerial: null,
  assetTag: null,
  description: null,
  status: 'active',
  zone: { id: 'zone-1' },
  deviceModel: null,
};

describe('deviceCoreFormValues', () => {
  it('maps nulls to empty strings and reads a lowercase status slug', () => {
    expect(deviceCoreFormValues(device)).toEqual({
      name: 'SW-1',
      nickname: '',
      systemSerial: 'SN-1',
      chassisSerial: '',
      assetTag: '',
      status: 'ACTIVE',
      deviceModelId: '',
      zoneId: 'zone-1',
      description: '',
    });
  });

  it('leaves the status blank when the device has none', () => {
    expect(deviceCoreFormValues({ ...device, status: undefined }).status).toBe('');
  });
});

describe('deviceCoreUpdateBody', () => {
  it('clears blank nullable columns and leaves a blank status or zone unchanged', () => {
    const body = deviceCoreUpdateBody({
      ...deviceCoreFormValues(device),
      nickname: '  ',
      status: '',
      zoneId: '',
    });

    expect(body).toEqual({
      name: 'SW-1',
      nickname: null,
      systemSerial: 'SN-1',
      chassisSerial: null,
      assetTag: null,
      description: '',
      deviceModelId: null,
    });
  });
});
