import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../exec', () => ({
  run: vi.fn(),
}));

import { clearOperationsForTests, getHandler, type HandlerContext } from '../../../dispatch/registry';
import { run } from '../../../exec';
import { registerNvidiaDetailedCollector } from '../nvidia-detailed';
import { registerNvidiaCollector } from '../nvidia';

const runMock = vi.mocked(run);
const ctx: HandlerContext = {
  work_id: 'w-1',
  signal: new AbortController().signal,
  reportProgress: () => {},
  emit: async () => {},
  resultDelivered: Promise.resolve(),
};

const missingBinary = (): Error => Object.assign(new Error('spawn nvidia-smi ENOENT'), { code: 'ENOENT' });

async function collect(collector: 'nvidia' | 'nvidia_detailed'): Promise<unknown> {
  const registration = getHandler(`collection.${collector}`);
  if (registration === undefined) throw new Error('collector not registered');
  return registration.output.parse(await registration.handler({}, ctx));
}

beforeEach(() => {
  runMock.mockReset();
  clearOperationsForTests();
  registerNvidiaCollector();
  registerNvidiaDetailedCollector();
});

describe.each(['nvidia', 'nvidia_detailed'] as const)('collection.%s on a GPU-less host', (collector) => {
  it('reports the contract empty object when nvidia-smi is not installed', async () => {
    runMock.mockRejectedValue(missingBinary());

    await expect(collect(collector)).resolves.toEqual({ [collector]: {} });
  });

  it('reports the contract empty object when nvidia-smi -L lists no GPU', async () => {
    runMock.mockResolvedValue({ stdout: 'No devices were found\n', stderr: '', exit_code: 6, duration_ms: 1 });

    await expect(collect(collector)).resolves.toEqual({ [collector]: {} });
  });

  it('still fails when nvidia-smi exists but cannot run', async () => {
    runMock.mockRejectedValue(new Error('command timed out after 10000ms: nvidia-smi -L'));

    await expect(collect(collector)).rejects.toThrow('nvidia-smi unavailable: command timed out');
  });
});

describe('collection.nvidia_detailed with GPUs present', () => {
  it('still fails when the detailed query returns no rows', async () => {
    runMock.mockImplementation(async (_cmd, args) =>
      args?.[0] === '-L'
        ? { stdout: 'GPU 0: NVIDIA H200 (UUID: GPU-1)\n', stderr: '', exit_code: 0, duration_ms: 1 }
        : { stdout: '', stderr: 'error', exit_code: 15, duration_ms: 1 },
    );

    await expect(collect('nvidia_detailed')).rejects.toThrow('nvidia-smi --query-gpu returned no rows');
  });
});
