import { describe, expect, it } from 'vitest';

import type { ConfigTreeEntry } from '@/contract';
import { dirtyDomain, fieldState, saveBody } from './draft-model';

const entry = (over: Partial<ConfigTreeEntry> & { path: string }): ConfigTreeEntry => {
  const base: ConfigTreeEntry = {
    label: 'Log level',
    group: 'Logging',
    description: 'why this knob exists',
    value: 'debug',
    default: 'debug',
    definedIn: [],
    secret: false,
    overridden: false,
    writable: true,
    kind: 'text',
    choices: [],
    danger: false,
    applyClass: 'reload-hub',
    ...over,
  };
  return { ...base, overridden: over.overridden ?? base.value !== base.default };
};

const PATH = 'stackDefaults.hub.LOG_LEVEL';

describe('fieldState', () => {
  it('marks an unsaved edit dirty and changed, and reverts it to the saved value', () => {
    const state = fieldState(PATH, { [PATH]: 'warn' }, entry({ path: PATH, value: 'info', default: 'debug' }));

    expect(state).toMatchObject({ dirty: true, changed: true, revertTo: 'info', canRevert: true });
  });

  it('reverts a saved override to the declared default', () => {
    const state = fieldState(PATH, {}, entry({ path: PATH, value: 'warn', default: 'debug' }));

    expect(state).toEqual({ dirty: false, overridden: true, changed: true, revertTo: 'debug', canRevert: true });
  });

  it('reports nothing for a knob on its default with no edit', () => {
    const state = fieldState(PATH, {}, entry({ path: PATH }));

    expect(state).toEqual({ dirty: false, overridden: false, changed: false, revertTo: null, canRevert: false });
  });

  it('counts a pending revert as an unsaved edit that can itself be undone', () => {
    const state = fieldState(PATH, { [PATH]: null }, entry({ path: PATH, value: 'warn', default: 'debug' }));

    expect(state).toMatchObject({ dirty: true, overridden: true, revertTo: 'warn', canRevert: true });
  });

  it('offers no revert for an override when nix declares no value to land on', () => {
    const state = fieldState(PATH, {}, entry({ path: PATH, value: '/checkouts/boss', default: '' }));

    expect(state).toMatchObject({ overridden: true, revertTo: null, canRevert: false });
  });

  it('offers no revert while a pin holds the path', () => {
    const pinned = entry({ path: PATH, value: 'warn', default: 'debug', pinnedBy: 'BROKKR_LOG' });

    expect(fieldState(PATH, {}, pinned).canRevert).toBe(false);
    expect(fieldState(PATH, { [PATH]: 'info' }, pinned).canRevert).toBe(false);
  });

  it('leaves an undetermined secret unchanged rather than calling it overridden', () => {
    const state = fieldState(PATH, {}, entry({ path: PATH, value: '***', default: '***', overridden: null }));

    expect(state.changed).toBe(false);
  });

  it('still lets an edit to a path the model does not declare be undone', () => {
    expect(fieldState(PATH, { [PATH]: 'warn' })).toMatchObject({ dirty: true, revertTo: null, canRevert: true });
  });
});

describe('dirtyDomain', () => {
  it('is null for an empty draft', () => {
    expect(dirtyDomain({})).toBeNull();
  });

  it('files a stack knob under the stack domain', () => {
    expect(dirtyDomain({ [PATH]: 'warn' })).toBe('stack');
  });

  it('files a fleet path an advanced edit reaches under the fleet domain', () => {
    expect(dirtyDomain({ 'fleet.autoStart': 'false' })).toBe('fleet');
  });

  it('takes the domain of the strongest class in the draft', () => {
    expect(dirtyDomain({ 'fleet.autoStart': 'false', 'identity.pg.user': 'alice' })).toBe('stack');
    expect(dirtyDomain({ [PATH]: 'warn', 'fleet.zones."a".bridges': '2' })).toBe('zones');
  });

  it('holds back the stack domain for a path no rule classifies', () => {
    expect(dirtyDomain({ 'remoteInfra.enable': 'true' })).toBe('stack');
  });
});

describe('saveBody', () => {
  it('sends the draft as the entries, null included', () => {
    expect(saveBody({ [PATH]: 'warn', 'ports.postgres': null })).toEqual({
      entries: { [PATH]: 'warn', 'ports.postgres': null },
    });
  });

  it('moves the slot out of the entries into its own field', () => {
    expect(saveBody({ 'stack.slot': '3', [PATH]: 'warn' })).toEqual({ entries: { [PATH]: 'warn' }, slot: 3 });
  });

  it('sends no slot when the draft does not move it', () => {
    expect(saveBody({ [PATH]: 'warn' })).not.toHaveProperty('slot');
  });
});
