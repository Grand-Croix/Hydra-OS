import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CapabilityGrantError, capabilityGrants } from '@hydrahost/plugins-config';
import { runHubPreflight } from '../hub-preflight';

const mocks = vi.hoisted(() => {
  const calls: string[] = [];
  class CapabilityGrantError extends Error {}
  return {
    calls,
    CapabilityGrantError,
    assertContractBindings: vi.fn(() => {
      calls.push('assert');
    }),
    assertCapabilityGrants: vi.fn((table: { problems: readonly { level: string }[] }) => {
      calls.push('grants');
      void table;
    }),
    applyEnabledPluginMigrations: vi.fn(async () => {
      calls.push('migrate');
    }),
  };
});

vi.mock('@hydrahost/plugins-config', () => ({
  default: [],
  CapabilityGrantError: mocks.CapabilityGrantError,
  contractBindings: { rows: [], problems: [], configFile: undefined },
  capabilityGrants: { rows: [], problems: [{ level: 'fail', message: 'plugin a declares gate:x without a grant' }] },
  assertContractBindings: mocks.assertContractBindings,
  assertCapabilityGrants: mocks.assertCapabilityGrants,
}));

vi.mock('../plugin-migrations', () => ({ applyEnabledPluginMigrations: mocks.applyEnabledPluginMigrations }));

describe('runHubPreflight', () => {
  beforeEach(() => {
    mocks.calls.length = 0;
    vi.clearAllMocks();
  });

  it('checks the contract bindings and the grants before it applies the plugin migrations', async () => {
    await runHubPreflight({ applyPluginMigrations: true });

    expect(mocks.calls).toEqual(['assert', 'grants', 'migrate']);
    expect(mocks.assertCapabilityGrants).toHaveBeenCalledWith(capabilityGrants);
  });

  it('skips the plugin migrations when the caller applied them already', async () => {
    await runHubPreflight({ applyPluginMigrations: false });

    expect(mocks.calls).toEqual(['assert', 'grants']);
  });

  it('stops before the plugin migrations when a binding check fails', async () => {
    mocks.assertContractBindings.mockImplementationOnce(() => {
      throw new Error('contract bindings failed (1 problem)');
    });

    await expect(runHubPreflight({ applyPluginMigrations: true })).rejects.toThrow('contract bindings failed');
    expect(mocks.assertCapabilityGrants).not.toHaveBeenCalled();
    expect(mocks.applyEnabledPluginMigrations).not.toHaveBeenCalled();
  });

  it('throws CapabilityGrantError before migrations when a grant is missing', async () => {
    mocks.assertCapabilityGrants.mockImplementationOnce((table) => {
      if (table.problems.some((problem) => problem.level === 'fail')) {
        throw new mocks.CapabilityGrantError('capability grants failed (1 problem)');
      }
    });

    await expect(runHubPreflight({ applyPluginMigrations: true })).rejects.toThrow(CapabilityGrantError);
    expect(mocks.calls).toEqual(['assert']);
    expect(mocks.applyEnabledPluginMigrations).not.toHaveBeenCalled();
  });
});
