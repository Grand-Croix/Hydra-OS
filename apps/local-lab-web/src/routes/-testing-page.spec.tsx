// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Run, TestScenario } from '@/contract';

type MutateHandlers = {
  onSuccess?: (res: unknown) => void;
  onError?: (err: unknown) => void;
};

const { lab, refuse } = vi.hoisted(() => {
  const lab = {
    reason: '',
    scenarios: [] as TestScenario[],
    runs: [] as Run[],
  };
  const refuse = () => ({
    isPending: false,
    mutate: (_vars: unknown, opts?: MutateHandlers) => opts?.onError?.({ status: 409, body: { error: lab.reason } }),
  });
  return { lab, refuse };
});

vi.mock('@/lib/api', () => ({
  tsr: {
    listTests: { useQuery: () => ({ data: { status: 200, body: lab.scenarios } }) },
    getFleetConfig: { useQuery: () => ({ data: undefined }) },
    startTest: { useMutation: refuse },
    cancelRun: { useMutation: refuse },
  },
}));
vi.mock('@/lib/use-test-runs', () => ({
  useTestRuns: () => ({ data: { status: 200, body: lab.runs }, refetch: () => Promise.resolve() }),
}));
vi.mock('@/components/timeline-panel', () => ({ TimelinePanel: () => null }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
}));

import { TestingPage } from './testing';

const run = (runId: string, status: Run['status']): Run => ({
  runId,
  section: 'test',
  opId: 'smoke',
  label: `smoke ${runId}`,
  status,
  startedAt: 1,
  finishedAt: null,
  exitCode: null,
  nodeIndex: null,
  origin: null,
  hasLog: false,
  hasResult: false,
});

beforeEach(() => {
  lab.reason = '';
  lab.scenarios = [{ id: 'smoke', label: 'Smoke', description: 'smoke suite', pinNode: false, destructive: false }];
  lab.runs = [run('run-a', 'running')];
});
afterEach(() => {
  cleanup();
});

describe('TestingPage refusals', () => {
  it("shows the lab's 409 start refusal in the start error box", () => {
    lab.reason = 'a destructive op is running';
    render(<TestingPage />);

    fireEvent.click(screen.getByText('Smoke'));

    expect(screen.getByText('a destructive op is running')).toBeTruthy();
  });

  it("shows a refused cancel as cancel failed with the lab's reason", () => {
    lab.reason = 'run already finished';
    render(<TestingPage />);

    fireEvent.click(screen.getByTitle('SIGTERM the vitest child'));

    expect(screen.getByText('cancel failed — run already finished')).toBeTruthy();
  });
});
