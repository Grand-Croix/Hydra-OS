import { ServiceUnavailableException } from '@nestjs/common';
import { vi } from 'vitest';

import type { ProcessComposeClient } from '../process-compose.client';
import { ProcessEnvService, resolveLivePid, type ProcFs } from '../process-env.service';
import type { RenderedConfigService } from '../rendered-config.service';

describe('ProcessEnvService.getProcessEnv — config unavailable → 503', () => {
  it('throws ServiceUnavailableException when renderedConfigPath rejects', async () => {
    const pc = { list: vi.fn(async () => []) };
    const rendered = { renderedConfigPath: vi.fn().mockRejectedValue(new Error('stale snapshot')) };
    const svc = new ProcessEnvService(
      pc as unknown as ProcessComposeClient,
      rendered as unknown as RenderedConfigService,
    );

    const err = await svc.getProcessEnv('x', false).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ServiceUnavailableException);
    expect((err as ServiceUnavailableException).message).toMatch(/rendered config unavailable/);
  });
});

interface FakeProc {
  comm: string;
  children?: number[];
  sockets?: string[];
}

function fakeFs(tree: Record<number, FakeProc>, listeners: Record<number, string[]> = {}): ProcFs {
  return {
    children: (pid) => tree[pid]?.children ?? [],
    comm: (pid) => tree[pid]?.comm ?? null,
    socketInodes: (pid) => new Set(tree[pid]?.sockets ?? []),
    listenInodes: (port) => new Set(listeners[port] ?? []),
    environ: () => '',
  };
}

const SPOKE_TREE: Record<number, FakeProc> = {
  100: { comm: 'devenv-tasks', children: [101] },
  101: { comm: 'bash', children: [102, 103] },
  102: { comm: 'node', children: [104] },
  103: { comm: 'sleep' },
  104: { comm: 'node', sockets: ['555'] },
};

describe('resolveLivePid', () => {
  it('reads the environ of the listener on the process port, not the wrapper pid', () => {
    expect(resolveLivePid(100, 8000, fakeFs(SPOKE_TREE, { 8000: ['555'] }))).toEqual({ pid: 104, comm: 'node' });
  });

  it('falls back to the reported pid when no listener or matching child resolves', () => {
    const fs = fakeFs({ 100: { comm: 'devenv-tasks', children: [101] }, 101: { comm: 'bash', children: [103] }, 103: { comm: 'sleep' } });

    expect(resolveLivePid(100, 8000, fs)).toMatchObject({ pid: 100 });
  });

  it('picks the first non-wrapper descendant when the process has no port', () => {
    expect(resolveLivePid(100, null, fakeFs(SPOKE_TREE, { 8000: ['555'] })).pid).toBe(102);
  });
});
