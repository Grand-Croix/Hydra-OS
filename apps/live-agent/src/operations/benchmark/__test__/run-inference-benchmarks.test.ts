import { beforeEach, describe, expect, it, vi } from 'vitest';

const { run, readdir, stat, readFile } = vi.hoisted(() => ({
  run: vi.fn(),
  readdir: vi.fn(),
  stat: vi.fn(),
  readFile: vi.fn(),
}));
vi.mock('../../../exec', () => ({ run }));
vi.mock('node:fs/promises', () => ({ readdir, stat, readFile }));
vi.mock('../../../logger', () => ({ makeLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { HOST_CHECKOUT, runInferenceBenchmarks } from '../run-inference-benchmarks';

const ok = { stdout: '', stderr: '', exit_code: 0, duration_ms: 1 };
const input = { suites: ['llm', 'image'], image_prefix: 'brokkr.lan:5000/bench/', runner_tag: 'latest' };

function dockerCalls(): string[][] {
  return run.mock.calls.filter(([cmd]) => cmd === 'docker').map(([, args]) => args as string[]);
}

beforeEach(() => {
  readdir.mockReset();
  stat.mockReset();
  readFile.mockReset();
  readdir.mockRejectedValue(new Error('ENOENT'));
  run.mockReset();
  run.mockImplementation(async (cmd: string, args: string[]) => {
    if (cmd === 'docker' && args[0] === 'create') return { ...ok, stdout: 'cid123\n' };
    return ok;
  });
});

describe('runInferenceBenchmarks', () => {
  it('pulls the runner from the image prefix and copies the checkout to the host before running', async () => {
    await runInferenceBenchmarks(input);
    const calls = dockerCalls();
    expect(calls[0]).toEqual(['pull', 'brokkr.lan:5000/bench/benchmark-runner:latest']);
    expect(calls[1]).toEqual(['create', 'brokkr.lan:5000/bench/benchmark-runner:latest']);
    expect(calls[2]).toEqual(['cp', 'cid123:/opt/inference-benchmarks', HOST_CHECKOUT]);
    expect(calls[3]).toEqual(['rm', '-f', 'cid123']);
  });

  it('runs each suite through the runner with the docker socket and the checkout mounted at the same path', async () => {
    await runInferenceBenchmarks(input);
    const runs = dockerCalls().filter((args) => args[0] === 'run');
    expect(runs).toHaveLength(2);
    expect(runs[0]).toContain('/var/run/docker.sock:/var/run/docker.sock');
    expect(runs[0]).toContain(`${HOST_CHECKOUT}:${HOST_CHECKOUT}`);
    expect(runs[0]).toContain('IMAGE_PREFIX=brokkr.lan:5000/bench/');
    expect(runs[0]?.slice(-2)).toEqual(['brokkr.lan:5000/bench/benchmark-runner:latest', 'llm']);
    expect(runs[1]?.at(-1)).toBe('image');
  });

  it('reports every suite as failed when no summary.json appears', async () => {
    const result = await runInferenceBenchmarks(input);
    expect(result).toEqual({ summaries: {}, failed_suites: ['llm', 'image'] });
  });

  it('keeps going after a suite that exits non-zero and reports progress per suite', async () => {
    run.mockImplementation(async (cmd: string, args: string[]) => {
      if (cmd === 'docker' && args[0] === 'create') return { ...ok, stdout: 'cid123\n' };
      if (cmd === 'docker' && args[0] === 'run' && args.at(-1) === 'llm') return { ...ok, exit_code: 1 };
      return ok;
    });
    const progress = vi.fn();
    const result = await runInferenceBenchmarks(input, progress);
    expect(result.failed_suites).toEqual(['llm', 'image']);
    expect(progress.mock.calls.map((c) => c[1])).toEqual([
      'pulling brokkr.lan:5000/bench/benchmark-runner:latest',
      'suite llm starting',
      'suite llm failed',
      'suite image starting',
      'suite image failed',
    ]);
  });

  it('throws when the runner image cannot be pulled', async () => {
    run.mockResolvedValue({ ...ok, exit_code: 1, stderr: 'manifest unknown' });
    await expect(runInferenceBenchmarks(input)).rejects.toThrow(/docker pull.*manifest unknown/);
  });

  it('returns the newest summary.json written after the suite started, keyed by suite', async () => {
    const llmSummary = { suite: 'llm', verdict: 'OK', workloads: {} };
    readdir.mockImplementation(async (dir: string) =>
      dir.endsWith('/llm') ? ['20260930T100000', '20260930T120000'] : [],
    );
    stat.mockResolvedValue({ mtimeMs: Date.now() + 60_000 });
    readFile.mockResolvedValue(JSON.stringify(llmSummary));

    const result = await runInferenceBenchmarks(input);

    expect(result).toEqual({ summaries: { llm: llmSummary }, failed_suites: ['image'] });
    expect(readFile).toHaveBeenCalledWith(
      `${HOST_CHECKOUT}/vllm_bench/results/llm/20260930T120000/summary.json`,
      'utf8',
    );
  });

  it('treats a summary.json older than the suite start as missing', async () => {
    readdir.mockResolvedValue(['20260101T000000']);
    stat.mockResolvedValue({ mtimeMs: Date.now() - 86_400_000 });
    readFile.mockResolvedValue(JSON.stringify({ suite: 'llm', verdict: 'OK' }));

    const result = await runInferenceBenchmarks(input);

    expect(result).toEqual({ summaries: {}, failed_suites: ['llm', 'image'] });
    expect(readFile).not.toHaveBeenCalled();
  });

  it('skips a run directory whose summary.json is unreadable and falls back to the next one', async () => {
    readdir.mockResolvedValue(['b-newer', 'a-older']);
    stat.mockResolvedValue({ mtimeMs: Date.now() + 1 });
    readFile.mockRejectedValueOnce(new Error('ENOENT')).mockResolvedValueOnce(JSON.stringify({ suite: 'llm' }));

    const result = await runInferenceBenchmarks({ ...input, suites: ['llm'] });

    expect(result.summaries.llm).toEqual({ suite: 'llm' });
  });

  it('refuses a suite name that could escape the results directory without running docker', async () => {
    const result = await runInferenceBenchmarks({ ...input, suites: ['../../etc', 'llm'] });

    expect(result.failed_suites).toEqual(['../../etc', 'llm']);
    const suiteRuns = dockerCalls().filter((args) => args[0] === 'run');
    expect(suiteRuns.map((args) => args.at(-1))).toEqual(['llm']);
    expect(readdir).not.toHaveBeenCalledWith(expect.stringContaining('etc'));
  });
});
