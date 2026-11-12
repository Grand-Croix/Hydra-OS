import { beforeEach, describe, expect, it, vi } from 'vitest';

import { composeHubModule } from '../hub-module';

const mocks = vi.hoisted(() => {
  const calls: string[] = [];
  class HubRoot {}
  return {
    calls,
    HubRoot,
    runHubPreflight: vi.fn(async (options: { applyPluginMigrations: boolean }) => {
      calls.push(`preflight ${String(options.applyPluginMigrations)}`);
    }),
  };
});

vi.mock('../common/bootstrap/hub-preflight', () => ({ runHubPreflight: mocks.runHubPreflight }));

vi.mock('../app.module', () => ({
  AppModule: {
    withPluginBackends: async () => {
      mocks.calls.push('backends');
      return { module: mocks.HubRoot };
    },
  },
}));

describe('composeHubModule', () => {
  beforeEach(() => {
    mocks.calls.length = 0;
    vi.clearAllMocks();
  });

  it('runs the preflight before it composes the plugin backends', async () => {
    const hubModule = await composeHubModule({ applyPluginMigrations: false });

    expect(mocks.calls).toEqual(['preflight false', 'backends']);
    expect(hubModule.module).toBe(mocks.HubRoot);
  });

  it('composes nothing when the preflight fails', async () => {
    mocks.runHubPreflight.mockRejectedValueOnce(new Error('contract bindings failed (3 problems)'));

    await expect(composeHubModule({ applyPluginMigrations: true })).rejects.toThrow('contract bindings failed');
    expect(mocks.calls).toEqual([]);
  });
});
