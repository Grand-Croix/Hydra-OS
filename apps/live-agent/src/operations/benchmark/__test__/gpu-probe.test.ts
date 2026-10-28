import { beforeEach, describe, expect, it, vi } from 'vitest';

const { run } = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../../../exec', () => ({ run }));

import { detectGpus } from '../gpu-probe';

beforeEach(() => {
  run.mockReset();
});

describe('detectGpus', () => {
  it('parses names out of nvidia-smi -L and ignores other lines', async () => {
    run.mockResolvedValue({
      stdout:
        'GPU 0: NVIDIA H100 80GB HBM3 (UUID: GPU-abc)\n  MIG 1g.10gb Device 0: (UUID: MIG-def)\nGPU 1: NVIDIA H100 80GB HBM3 (UUID: GPU-ghi)\n',
      stderr: '',
      exit_code: 0,
    });
    expect(await detectGpus()).toEqual({
      count: 2,
      names: ['NVIDIA H100 80GB HBM3', 'NVIDIA H100 80GB HBM3'],
      exit_code: 0,
    });
  });

  it('keeps the exit code and reports the error when nvidia-smi fails', async () => {
    run.mockResolvedValue({ stdout: '', stderr: 'driver not loaded', exit_code: 9 });
    const probe = await detectGpus();
    expect(probe.count).toBe(0);
    expect(probe.exit_code).toBe(9);
    expect(probe.error).toContain('driver not loaded');
  });

  it('uses exit code 6 when nvidia-smi cannot be spawned', async () => {
    run.mockRejectedValue(new Error('spawn nvidia-smi ENOENT'));
    const probe = await detectGpus();
    expect(probe).toMatchObject({ count: 0, names: [], exit_code: 6 });
    expect(probe.error).toContain('ENOENT');
  });
});
