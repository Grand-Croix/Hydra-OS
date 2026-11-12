import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  digestFor,
  pendingClasses,
  pendingPaths,
  readOrAdoptSnapshot,
  readSnapshot,
  snapshotPath,
  writeSnapshot,
  type OverlayEntries,
} from '../applied-snapshot';
import { useScratchState } from './isolated-state';

const ENTRIES: OverlayEntries = {
  'stackDefaults.hub.LOG_LEVEL': 'warn',
  'ports.postgres': '5433',
  'telemetry.enable': 'true',
  'stack.fleetNodeCount': '9',
};

const WITH_DESTRUCTIVE: OverlayEntries = { ...ENTRIES, 'stack.slot': '3', 'identity.pg.user': '"other"' };

const ignoreWriteError = (): void => undefined;

const writeRaw = (text: string): void => {
  const path = snapshotPath()!;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

describe('applied snapshot', () => {
  useScratchState();

  it('digests the same entries the same way whatever order they arrive in', () => {
    const forward = { 'stackDefaults.hub.A': '1', 'stackDefaults.hub.B': '2' };
    const reversed = { 'stackDefaults.hub.B': '2', 'stackDefaults.hub.A': '1' };

    expect(digestFor('reload-hub', forward)).toBe(digestFor('reload-hub', reversed));
    expect(digestFor('reload-hub', forward)).not.toBe(digestFor('reload-hub', { ...forward, 'stackDefaults.hub.A': '3' }));
  });

  it('ignores entries another class owns when it digests one class', () => {
    expect(digestFor('reload-hub', ENTRIES)).toBe(digestFor('reload-hub', { 'stackDefaults.hub.LOG_LEVEL': 'warn' }));
  });

  it('reads a missing file as every class holding an override pending', () => {
    expect(readSnapshot()).toBeNull();
    expect(pendingClasses(ENTRIES, null)).toEqual(['reload-hub', 'rebind-recreate']);
  });

  it('treats a corrupt file as missing', () => {
    writeRaw('{ not json');

    expect(readSnapshot()).toBeNull();
  });

  it('treats a file written under another schema as missing', () => {
    writeRaw(JSON.stringify({ schemaVersion: 2, byClass: {} }));

    expect(readSnapshot()).toBeNull();
  });

  it('clears a recorded class and leaves the others pending', () => {
    writeSnapshot(['reload-hub'], ENTRIES, 'run-1');

    expect(pendingClasses(ENTRIES, readSnapshot())).toEqual(['rebind-recreate']);
    expect(readSnapshot()?.byClass['reload-hub']?.runId).toBe('run-1');
  });

  it('keeps a class recorded by an earlier run when a later run records another', () => {
    writeSnapshot(['reload-hub'], ENTRIES, 'run-1');
    writeSnapshot(['rebind-recreate'], ENTRIES, 'run-2');

    expect(pendingClasses(ENTRIES, readSnapshot())).toEqual([]);
  });

  it('names a path reverted after an apply, which leaves the overlay but still needs the apply', () => {
    writeSnapshot(['reload-hub'], ENTRIES, 'run-1');
    const reverted = { 'ports.postgres': '5433' };

    expect(pendingClasses(reverted, readSnapshot())).toContain('reload-hub');
    expect(pendingPaths(reverted, readSnapshot())).toContain('stackDefaults.hub.LOG_LEVEL');
  });

  it('clears itself when a path returns to the value the last apply recorded', () => {
    writeSnapshot(['reload-hub', 'rebind-recreate'], ENTRIES, 'run-1');
    const moved = { ...ENTRIES, 'stackDefaults.hub.LOG_LEVEL': 'info' };

    expect(pendingPaths(moved, readSnapshot())).toEqual(['stackDefaults.hub.LOG_LEVEL']);
    expect(pendingClasses(ENTRIES, readSnapshot())).not.toContain('reload-hub');
  });

  it('never stores the fleet class, whose applied state the engine manifest owns', () => {
    writeSnapshot(['fleet-op', 'auto', 'reload-hub'], ENTRIES, 'run-1');

    expect(Object.keys(readSnapshot()?.byClass ?? {}).sort()).toEqual(['datastore-reset', 'reload-hub', 'reslot']);
  });

  it('adopts the destructive classes over a missing file and leaves the other overrides pending', () => {
    const snapshot = readOrAdoptSnapshot(WITH_DESTRUCTIVE, ignoreWriteError);

    expect(pendingClasses(WITH_DESTRUCTIVE, snapshot)).toEqual(['reload-hub', 'rebind-recreate']);
    expect(Object.keys(readSnapshot()?.byClass ?? {}).sort()).toEqual(['datastore-reset', 'reslot']);
  });

  it('adopts the destructive classes over a corrupt file the same way', () => {
    writeRaw('{ not json');

    expect(pendingClasses(WITH_DESTRUCTIVE, readOrAdoptSnapshot(WITH_DESTRUCTIVE, ignoreWriteError))).toEqual([
      'reload-hub',
      'rebind-recreate',
    ]);
  });

  it('keeps a destructive change saved after the adoption pending', () => {
    readOrAdoptSnapshot(ENTRIES, ignoreWriteError);

    expect(pendingClasses(WITH_DESTRUCTIVE, readOrAdoptSnapshot(WITH_DESTRUCTIVE, ignoreWriteError))).toEqual([
      'reload-hub',
      'rebind-recreate',
      'reslot',
      'datastore-reset',
    ]);
  });

  it('adopts the destructive classes when the first write records another class', () => {
    writeSnapshot(['reload-hub'], WITH_DESTRUCTIVE, 'run-1');

    expect(pendingClasses(WITH_DESTRUCTIVE, readSnapshot())).toEqual(['rebind-recreate']);
  });

  it('still adopts when the adoption cannot be written, and reports the failure', () => {
    const blocker = join(process.env.DEVENV_STATE!, 'not-a-dir');
    writeFileSync(blocker, '');
    vi.stubEnv('DEVENV_STATE', blocker);
    const errors: unknown[] = [];

    const snapshot = readOrAdoptSnapshot(WITH_DESTRUCTIVE, (e) => errors.push(e));

    expect(pendingClasses(WITH_DESTRUCTIVE, snapshot)).toEqual(['reload-hub', 'rebind-recreate']);
    expect(errors).toHaveLength(1);
  });

  it('does nothing without a state directory to write into', () => {
    delete process.env.DEVENV_STATE;

    writeSnapshot(['reload-hub'], ENTRIES, 'run-1');

    expect(readSnapshot()).toBeNull();
  });
});
