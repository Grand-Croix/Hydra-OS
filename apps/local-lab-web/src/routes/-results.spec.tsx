// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Run } from '@/contract';

type PurgeHandlers = {
  onSuccess?: (res: { status: number; body: { purged: number; skipped: string[] } }) => void;
  onError?: (err: unknown) => void;
};

const { lab } = vi.hoisted(() => ({
  lab: {
    runs: [] as Run[],
    purged: [] as unknown[],
    answer: (_opts: PurgeHandlers | undefined) => {},
    errors: [] as string[],
    infos: [] as string[],
  },
}));

vi.mock('@/lib/api', () => ({
  tsr: {
    purgeTestRuns: {
      useMutation: () => ({
        mutate: (v: { body: unknown }, opts?: PurgeHandlers) => {
          lab.purged.push(v.body);
          lab.answer(opts);
        },
      }),
    },
    getTestResult: { useQuery: () => ({ data: undefined }) },
  },
}));
vi.mock('@/lib/use-test-runs', () => ({
  useTestRuns: () => ({ data: { status: 200, body: lab.runs }, refetch: () => Promise.resolve() }),
}));
vi.mock('@/lib/toast', () => ({
  useToast: () => ({
    ok: () => {},
    error: (m: string) => lab.errors.push(m),
    info: (m: string) => lab.infos.push(m),
  }),
}));
vi.mock('@/components/timeline-panel', () => ({ TimelinePanel: () => null }));

import { ResultsPage } from './results';

const run = (runId: string, status: Run['status'] = 'passed'): Run => ({
  runId,
  section: 'test',
  opId: 'smoke',
  label: `smoke ${runId}`,
  status,
  startedAt: 1,
  finishedAt: 2,
  exitCode: 0,
  nodeIndex: null,
  origin: null,
  hasLog: false,
  hasResult: false,
});

const purgeOne = () => fireEvent.click(screen.getAllByTitle('Purge this run')[0]);

beforeEach(() => {
  lab.runs = [run('run-a'), run('run-b', 'running')];
  lab.purged = [];
  lab.answer = (opts) => opts?.onSuccess?.({ status: 200, body: { purged: 1, skipped: [] } });
  lab.errors = [];
  lab.infos = [];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ResultsPage per-run purge', () => {
  it('asks before purging one run, and purges nothing on a decline', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<ResultsPage />);

    purgeOne();

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('smoke run-a'));
    expect(lab.purged).toEqual([]);
  });

  it('purges the one run once confirmed', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ResultsPage />);

    purgeOne();

    expect(lab.purged).toEqual([{ runId: 'run-a' }]);
  });

  it('toasts the 409 the lab answers for a run that is still running', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    lab.answer = (opts) =>
      opts?.onError?.({ status: 409, body: { error: "test run 'run-a' is still running — cancel it first" } });
    render(<ResultsPage />);

    purgeOne();

    expect(lab.errors).toEqual([expect.stringContaining("test run 'run-a' is still running")]);
  });
});

describe('ResultsPage purge-all', () => {
  const purgeAll = () => fireEvent.click(screen.getByText('purge all'));

  it('names the running runs a purge-all left in place', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    lab.answer = (opts) => opts?.onSuccess?.({ status: 200, body: { purged: 1, skipped: ['run-b'] } });
    render(<ResultsPage />);

    purgeAll();

    expect(lab.purged).toEqual([{}]);
    expect(lab.infos).toEqual([expect.stringContaining('1 run still running')]);
  });

  it('toasts a purge-all the lab refused', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    lab.answer = (opts) => opts?.onError?.(new Error('network down'));
    render(<ResultsPage />);

    purgeAll();

    expect(lab.errors).toEqual([expect.stringContaining('network down')]);
  });
});
