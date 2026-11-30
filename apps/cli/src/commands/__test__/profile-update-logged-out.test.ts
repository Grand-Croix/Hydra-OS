// `account profile update` while logged out must fail through the spinner's error path (red message,
// exit 1) rather than rejecting out of commander as a raw stack trace.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Command } from 'commander';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const home = mkdtempSync(join(tmpdir(), 'hydraos-cli-home-'));
vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:os')>();
  return { ...actual, homedir: () => home, default: { ...actual, homedir: () => home } };
});

const spinnerFail = vi.fn();
vi.mock('ora', () => ({
  default: () => {
    const spinner = { start: () => spinner, stop: vi.fn(), fail: spinnerFail };
    return spinner;
  },
}));

vi.mock('../../core/account/profile.js', () => ({
  getProfile: vi.fn(),
  updateProfile: vi.fn(),
}));

const { registerAccountProfileCommands } = await import('../account/profile.js');
const { saveConfig, invalidateConfigCache } = await import('../../config/env.js');
const { invalidateSessionCaches } = await import('../../config/store.js');
const profileCore = await import('../../core/account/profile.js');

class ExitError extends Error {
  constructor(readonly code: number | string | null | undefined) {
    super(`process.exit(${String(code)})`);
  }
}

async function runUpdate(): Promise<void> {
  const account = new Command('account');
  account.exitOverride();
  registerAccountProfileCommands(account);
  await account.parseAsync(['profile', 'update', '--first-name', 'Ada', '--last-name', 'Lovelace'], {
    from: 'user',
  });
}

describe('account profile update while logged out', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env['BROKKR_BRIDGE'];
    delete process.env['HYDRAOS_API_KEY'];
    saveConfig({ activeEnv: 'local', environments: { local: { apiUrl: 'http://localhost:3000' } } });
    invalidateConfigCache();
    invalidateSessionCaches();
    vi.spyOn(process, 'exit').mockImplementation((code) => {
      throw new ExitError(code);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it('reports "Not logged in" through the spinner and exits 1', async () => {
    const result = await runUpdate().then(
      () => null,
      (err: unknown) => err,
    );

    expect(result).toBeInstanceOf(ExitError);
    expect(result).toMatchObject({ code: 1 });
    expect(spinnerFail).toHaveBeenCalledWith(expect.stringContaining('Not logged in'));
    expect(profileCore.updateProfile).not.toHaveBeenCalled();
  });
});
