import { beforeEach, describe, expect, it, vi } from 'vitest';

const { run, mkdir, readFile, logger } = vi.hoisted(() => ({
  run: vi.fn(),
  mkdir: vi.fn(),
  readFile: vi.fn(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../exec', () => ({ run }));
vi.mock('node:fs/promises', () => ({ mkdir, readFile }));
vi.mock('../../../logger', () => ({ makeLogger: () => logger }));

import { GPUVAL_ROOT, gpuvalArgs, runGpuval, type RunGpuvalInput } from '../run-gpuval';

const ok = { stdout: '', stderr: '', exit_code: 0, duration_ms: 1 };
const input: RunGpuvalInput = {
  runner_image: 'brokkr.lan:5000/project/gpuval-runner:v1.0.0',
  image_prefix: 'brokkr.lan:5000/project/',
  profile: 'standard',
  run_id: 'run-1',
  timeout_s: 3600,
};

function dockerCall(sub: string) {
  return run.mock.calls.find(([cmd, args]) => cmd === 'docker' && args[0] === sub);
}

function missingFile() {
  return Object.assign(new Error('ENOENT: no such file or directory'), { code: 'ENOENT' });
}

beforeEach(() => {
  run.mockReset();
  mkdir.mockReset();
  readFile.mockReset();
  logger.warn.mockReset();
  run.mockResolvedValue(ok);
  mkdir.mockResolvedValue(undefined);
  readFile.mockRejectedValue(missingFile());
});

describe('gpuvalArgs', () => {
  it('runs the profile with the output on the scratch disk and the model cache on /models', () => {
    const args = gpuvalArgs(input, 'brokkr-gpuval-ab12', `${GPUVAL_ROOT}/run-1`, []);

    expect(args.slice(0, 4)).toEqual(['run', '--rm', '--name', 'brokkr-gpuval-ab12']);
    expect(args).toContain('/var/run/docker.sock:/var/run/docker.sock');
    expect(args).toContain('/scratch/gpuval:/scratch/gpuval');
    expect(args.slice(args.indexOf(input.runner_image))).toEqual([
      input.runner_image,
      'run',
      '--profile',
      'standard',
      '--output',
      '/scratch/gpuval/run-1',
      '--model-cache',
      '/models',
      '--image-prefix',
      'brokkr.lan:5000/project/',
    ]);
  });

  it('passes the test selection and the expected GPU count', () => {
    const args = gpuvalArgs({ ...input, tests: ['health', 'primitives.gemm'], expect_gpus: 8 }, 'r', '/o', []);

    expect(args.slice(args.indexOf('--only'), args.indexOf('--only') + 2)).toEqual(['--only', 'health,primitives.gemm']);
    expect(args.slice(args.indexOf('--expect-gpus'), args.indexOf('--expect-gpus') + 2)).toEqual([
      '--expect-gpus',
      '8',
    ]);
  });

  it('names the environment variables without their values', () => {
    const args = gpuvalArgs(input, 'r', '/o', ['HF_ENDPOINT', 'HF_TOKEN']);

    expect(args.filter((_, index) => args[index - 1] === '-e')).toEqual(['HF_ENDPOINT', 'HF_TOKEN']);
  });
});

describe('runGpuval', () => {
  it('fails before the run when the runner image cannot be pulled', async () => {
    run.mockResolvedValueOnce({ ...ok, exit_code: 1, stderr: 'manifest unknown' });

    await expect(runGpuval(input)).rejects.toThrow(/docker pull .*failed \(exit=1\): manifest unknown/);
    expect(dockerCall('run')).toBeUndefined();
  });

  it('names the runner without the registry path while it pulls', async () => {
    const progress: string[] = [];

    await runGpuval(input, (_fraction, message) => progress.push(message)).catch(() => undefined);

    expect(progress[0]).toBe('pulling gpuval-runner:v1.0.0');
  });

  it('keeps the registry path out of a failed pull', async () => {
    run.mockResolvedValueOnce({
      ...ok,
      exit_code: 1,
      stderr: `manifest for ${input.runner_image} not found`,
    });

    const error = await runGpuval(input).catch((caught: unknown) => caught);

    expect(String(error)).toContain('manifest for gpuval-runner:v1.0.0 not found');
    expect(String(error)).not.toContain(input.image_prefix);
  });

  it('keeps the registry path out of a pull that times out', async () => {
    run.mockRejectedValueOnce(new Error(`command timed out: docker pull ${input.runner_image}`));

    const error = await runGpuval(input).catch((caught: unknown) => caught);

    expect(String(error)).toContain('command timed out: docker pull gpuval-runner:v1.0.0');
    expect(String(error)).not.toContain(input.image_prefix);
  });

  it('keeps the token out of argv and hands it to docker through the environment', async () => {
    await runGpuval({ ...input, hf_endpoint: 'http://brokkr.lan:8095', hf_token: 'hf_secret' }).catch(() => undefined);

    const [, args, options] = dockerCall('run') ?? [];
    expect(JSON.stringify(args)).not.toContain('hf_secret');
    expect(options.env.HF_TOKEN).toBe('hf_secret');
    expect(options.env.HF_ENDPOINT).toBe('http://brokkr.lan:8095');
    expect(options.redact('token hf_secret here')).toBe('token [REDACTED] here');
  });

  it('strips the registry prefix from everything it redacts', async () => {
    await runGpuval(input).catch(() => undefined);

    const redact = dockerCall('run')?.[2].redact;
    expect(redact('pull brokkr.lan:5000/project/gpuval-tools@sha256:abc failed')).toBe(
      'pull gpuval-tools@sha256:abc failed',
    );
  });

  it('gives the run the timeout the bridge chose', async () => {
    await runGpuval(input).catch(() => undefined);

    expect(dockerCall('run')?.[2].timeout_ms).toBe(3_600_000);
  });

  it('reports that gpuval wrote no report, with its exit code', async () => {
    run.mockImplementation(async (_cmd: string, args: string[]) =>
      args[0] === 'run' ? { ...ok, exit_code: 3, stderr: 'gpuval: unknown profile' } : ok,
    );

    await expect(runGpuval(input)).rejects.toThrow('gpuval wrote no report.json (exit 3)');
    expect(dockerCall('stop')).toBeUndefined();
  });

  it('stops the runner with its own signal when the run times out, then reads the report', async () => {
    run.mockImplementation(async (_cmd: string, args: string[]) => {
      if (args[0] === 'run') throw new Error('timed out');
      return ok;
    });

    await expect(runGpuval(input)).rejects.toThrow('gpuval wrote no report.json (exit -1)');
    const [, stopArgs, stopOptions] = dockerCall('stop') ?? [];
    expect(stopArgs.slice(0, 3)).toEqual(['stop', '-t', '120']);
    expect(stopArgs[3]).toMatch(/^brokkr-gpuval-[0-9a-f]{8}$/);
    expect(stopOptions.signal.aborted).toBe(false);
    expect(readFile).toHaveBeenCalledWith('/scratch/gpuval/run-1/report.json', 'utf8');
  });

  it('rejects a report.json that is not JSON', async () => {
    readFile.mockResolvedValue('{"schema": ');

    await expect(runGpuval(input)).rejects.toThrow('gpuval report.json is not valid JSON (exit 0)');
  });

  it('rejects a report that does not match the v1 schema', async () => {
    readFile.mockResolvedValue('{}');

    await expect(runGpuval(input)).rejects.toThrow(/does not match gpuval.report\/v1/);
  });
});
