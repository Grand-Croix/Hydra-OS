import { beforeEach, describe, expect, it, vi } from 'vitest';

const { run } = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../../../exec', () => ({ run }));

import { checkGpus } from '../check-gpus';

beforeEach(() => {
  run.mockReset();
});

describe('checkGpus', () => {
  it('counts the GPUs nvidia-smi lists', async () => {
    run.mockResolvedValue({
      stdout: 'GPU 0: NVIDIA A100-SXM4-40GB (UUID: GPU-1111)\nGPU 1: NVIDIA A100-SXM4-40GB (UUID: GPU-2222)\n',
      stderr: '',
      exit_code: 0,
    });
    const result = await checkGpus();
    expect(result).toEqual({
      gpu_count: 2,
      gpus: ['NVIDIA A100-SXM4-40GB', 'NVIDIA A100-SXM4-40GB'],
      skip_benchmarks: false,
    });
    expect(run.mock.calls[0]?.[0]).toBe('nvidia-smi');
    expect(run.mock.calls[0]?.[1]).toEqual(['-L']);
  });

  it('skips the benchmarks when no GPU is listed', async () => {
    run.mockResolvedValue({ stdout: '\n', stderr: '', exit_code: 0 });
    const result = await checkGpus();
    expect(result).toEqual({ gpu_count: 0, gpus: [], skip_benchmarks: true });
  });

  it('skips the benchmarks and reports the error when nvidia-smi fails', async () => {
    run.mockResolvedValue({ stdout: '', stderr: 'NVIDIA-SMI has failed', exit_code: 9 });
    const result = await checkGpus();
    expect(result.skip_benchmarks).toBe(true);
    expect(result.gpu_count).toBe(0);
    expect(result.gpu_check_error).toContain('exit=9');
    expect(result.gpu_check_error).toContain('NVIDIA-SMI has failed');
  });

  it('skips the benchmarks and reports the error when nvidia-smi is missing', async () => {
    run.mockRejectedValue(new Error('spawn nvidia-smi ENOENT'));
    const result = await checkGpus();
    expect(result.skip_benchmarks).toBe(true);
    expect(result.gpu_check_error).toContain('ENOENT');
  });
});
