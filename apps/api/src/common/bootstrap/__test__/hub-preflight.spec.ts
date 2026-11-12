import { beforeEach, describe, expect, it, vi } from 'vitest';

import { runHubPreflight } from '../hub-preflight';

const mocks = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    calls,
    assertContractBindings: vi.fn(() => {
      calls.push('assert');
    }),
    applyEnabledPluginMigrations: vi.fn(async () => {
      calls.push('migrate');
    }),
  };
});

vi.mock('@hydrahost/plugins-config', () => ({
  default: [],
  contractBindings: { rows: [], problems: [], configFile: undefined },
  assertContractBindings: mocks.assertContractBindings,
}));

vi.mock('../plugin-migrations', () => ({ applyEnabledPluginMigrations: mocks.applyEnabledPluginMigrations }));

describe('runHubPreflight', () => {
  beforeEach(() => {
    mocks.calls.length = 0;
    vi.clearAllMocks();
  });

  it('checks the contract bindings before it applies the plugin migrations', async () => {
    await runHubPreflight({ applyPluginMigrations: true });

    expect(mocks.calls).toEqual(['assert', 'migrate']);
  });

  it('skips the plugin migrations when the caller applied them already', async () => {
    await runHubPreflight({ applyPluginMigrations: false });

    expect(mocks.calls).toEqual(['assert']);
  });

  it('stops before the plugin migrations when a binding check fails', async () => {
    mocks.assertContractBindings.mockImplementationOnce(() => {
      throw new Error('contract bindings failed (1 problem)');
    });

    await expect(runHubPreflight({ applyPluginMigrations: true })).rejects.toThrow('contract bindings failed');
    expect(mocks.applyEnabledPluginMigrations).not.toHaveBeenCalled();
  });
});
