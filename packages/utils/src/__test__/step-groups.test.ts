import { describe, expect, it } from 'vitest';
import { isSagaPlanManifestRow, SAGA_PLAN_STEP_NAME } from '../saga-runs';
import { HUB_STEP_GROUPS, isStepGroupId, STEP_GROUP_LABELS, stepGroupLabel } from '../step-groups';

describe('stepGroupLabel', () => {
  it('names every declared group with one label', () => {
    expect(stepGroupLabel('network_boot')).toBe('Network boot');
    expect(stepGroupLabel('live_setup')).toBe('Connect to the live OS');
    expect(stepGroupLabel('check_in')).toBe('Check-in');
  });

  it('reads a group this build does not know as its id', () => {
    expect(stepGroupLabel('firmware_update')).toBe('firmware_update');
    expect(stepGroupLabel('toString')).toBe('toString');
  });
});

describe('isStepGroupId', () => {
  it('accepts the declared ids and nothing inherited', () => {
    expect(Object.keys(STEP_GROUP_LABELS).every((id) => isStepGroupId(id))).toBe(true);
    expect(isStepGroupId('constructor')).toBe(false);
  });
});

describe('HUB_STEP_GROUPS', () => {
  it('files the phone-home row under check-in', () => {
    expect(HUB_STEP_GROUPS.get('phone_home')).toBe('check_in');
    expect(HUB_STEP_GROUPS.get('stuck_sweep')).toBeUndefined();
  });
});

describe('isSagaPlanManifestRow', () => {
  it('matches the running plan row only', () => {
    expect(SAGA_PLAN_STEP_NAME).toBe('__plan__');
    expect(isSagaPlanManifestRow('__plan__', 'running')).toBe(true);
    expect(isSagaPlanManifestRow('__plan__', 'failed')).toBe(false);
    expect(isSagaPlanManifestRow('__plan__', 'complete')).toBe(false);
    expect(isSagaPlanManifestRow('power_off', 'running')).toBe(false);
  });
});
