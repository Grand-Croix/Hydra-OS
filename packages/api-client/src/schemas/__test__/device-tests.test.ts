import { DeviceTestStatus, DeviceTestType } from '@repo/database/enums';
import { describe, expect, it } from 'vitest';
import { DeviceTestStatusValues, DeviceTestTypeValues } from '../device-tests';

describe('DeviceTestTypeValues', () => {
  it('derives its members from the prisma DeviceTestType enum', () => {
    expect([...DeviceTestTypeValues].sort()).toEqual(Object.values(DeviceTestType).sort());
  });
});

describe('DeviceTestStatusValues', () => {
  it('derives its members from the prisma DeviceTestStatus enum', () => {
    expect([...DeviceTestStatusValues].sort()).toEqual(Object.values(DeviceTestStatus).sort());
  });

  it('keeps lifecycle filter order with Running before Completed', () => {
    expect(DeviceTestStatusValues).toEqual(['Running', 'Completed']);
  });
});
