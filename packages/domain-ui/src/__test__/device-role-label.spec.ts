import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { deviceRoleLabel as fromRackViews } from '../components/rack-views';
import { DEVICE_ROLE_LABELS, deviceRoleLabel } from '../device-role-label';

describe('device-role-label leaf module', () => {
  it('labels the stored roles and leaves unknown or empty ones alone', () => {
    expect(DEVICE_ROLE_LABELS).toEqual({
      Bridge: 'Zone Controller',
      NetworkSwitch: 'Network switch',
      RackBrush: 'Rack brush',
      PatchPanel: 'Patch panel',
    });
    expect(deviceRoleLabel('Bridge')).toBe('Zone Controller');
    expect(deviceRoleLabel('PDU')).toBe('PDU');
    expect(deviceRoleLabel(null)).toBe('No role');
  });

  it('is the same function rack-views re-exports for existing importers', () => {
    expect(fromRackViews).toBe(deviceRoleLabel);
  });

  it('imports nothing, so a data hook can use it without router or component wiring', () => {
    const source = readFileSync(join(import.meta.dirname, '../device-role-label.ts'), 'utf8');
    expect(source).not.toMatch(/^\s*import\s/m);
  });
});
