import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

const home = mkdtempSync(join(tmpdir(), 'hydraos-cli-bridge-'));
vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:os')>();
  return { ...actual, homedir: () => home, default: { ...actual, homedir: () => home } };
});

// DEFAULT_CONFIG reads the env at module load; the browser bundle sets BROKKR_BRIDGE and no BROKKR_DEFAULT_ENV.
const originalBridge = process.env.BROKKR_BRIDGE;
const originalDefaultEnv = process.env.BROKKR_DEFAULT_ENV;
process.env.BROKKR_BRIDGE = '1';
delete process.env.BROKKR_DEFAULT_ENV;
const { getActiveEnv, getConnectionMode, listEnvironments } = await import('../env.js');

describe('bridge mode default environment', () => {
  afterAll(() => {
    if (originalBridge === undefined) delete process.env.BROKKR_BRIDGE;
    else process.env.BROKKR_BRIDGE = originalBridge;
    if (originalDefaultEnv === undefined) delete process.env.BROKKR_DEFAULT_ENV;
    else process.env.BROKKR_DEFAULT_ENV = originalDefaultEnv;
    rmSync(home, { recursive: true, force: true });
  });

  it('selects the vm env, which the TUI header shows as "Hydra OS · Browser Session · vm"', () => {
    expect(getConnectionMode()).toBe('bridge');
    expect(getActiveEnv()).toBe('vm');
    expect(listEnvironments().find((e) => e.active)).toMatchObject({ name: 'vm', connectionMode: 'bridge' });
  });
});
