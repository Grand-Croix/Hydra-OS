import type { LifecycleJobEvent, LifecycleJobEventsResponse } from '@repo/api-client';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { diagnosticsWrapper, fakeDiagnosticsApi } from '../../test/diagnostics-harness';
import { STEP_EVENTS_POLL_MS, STEP_TAIL_GRACE_MS } from '../poll-intervals';
import { foldJobTimeline, sagaJobState, useJobTimeline, type TimelineJob } from '../saga-timeline';
import type { DiagnosticsApi } from '../use-diagnostics-api';

const jobEvents = vi.fn<DiagnosticsApi['jobEvents']>();
const gate = { canView: true };

const api = () =>
  fakeDiagnosticsApi({
    jobEvents,
    gates: { isLoading: false, can: (name) => (name === 'jobs.view' ? gate.canView : true) },
  });

const event = (over: Partial<LifecycleJobEvent> = {}): LifecycleJobEvent => ({
  id: 'e-1',
  sagaName: 'provision',
  stepName: 'set_boot_order',
  operation: null,
  eventType: 'stage_changed',
  status: 'complete',
  result: null,
  error: null,
  attempt: 0,
  deadlineAtMs: null,
  warning: null,
  occurredAt: '2026-09-16T12:00:00.000Z',
  recordedAt: '2026-09-16T12:00:00.000Z',
  origin: 'bridge',
  ...over,
});

const page = (data: LifecycleJobEvent[]): LifecycleJobEventsResponse => ({
  data,
  meta: { truncated: false, cap: 500 },
});

const RUNNING: TimelineJob = { inFlight: true, phase: 'RUNNING' };
const COMPLETED: TimelineJob = { inFlight: false, phase: 'COMPLETED' };

function renderTimeline(job: TimelineJob | undefined) {
  return renderHook(({ current }) => useJobTimeline('job-1', current), {
    initialProps: { current: job },
    wrapper: diagnosticsWrapper(api()),
  });
}

afterEach(() => {
  vi.useRealTimers();
  jobEvents.mockReset();
  gate.canView = true;
});

describe('sagaJobState', () => {
  it('reads an unknown or in-flight job as open, a completed one as completed and any other as ended', () => {
    expect(sagaJobState(undefined)).toBe('open');
    expect(sagaJobState(RUNNING)).toBe('open');
    expect(sagaJobState(COMPLETED)).toBe('completed');
    expect(sagaJobState({ inFlight: false, phase: 'Completed' })).toBe('completed');
    expect(sagaJobState({ inFlight: false, phase: 'ABORTED' })).toBe('ended');
  });
});

describe('foldJobTimeline', () => {
  it('reads the plan manifest through the api schema', () => {
    const timeline = foldJobTimeline(
      [
        event({
          stepName: '__plan__',
          status: 'running',
          result: { steps: [{ step_name: 'power_off', operation: 'Power off server', group: 'power_cycle' }] },
        }),
      ],
      'open',
    );
    expect(timeline.runs[0]?.planned).toBe(true);
    expect(timeline.runs[0]?.steps[0]).toMatchObject({
      stepName: 'power_off',
      status: 'upcoming',
      groupId: 'power_cycle',
    });
  });
});

describe('useJobTimeline', () => {
  it('does not query without the history gate', () => {
    gate.canView = false;
    const { result } = renderTimeline(COMPLETED);
    expect(result.current.kind).toBe('forbidden');
    expect(jobEvents).not.toHaveBeenCalled();
  });

  it('folds the events once they load', async () => {
    jobEvents.mockResolvedValue(page([event()]));
    const { result } = renderTimeline(COMPLETED);
    await waitFor(() => expect(result.current.kind).toBe('ready'));
    expect(result.current).toMatchObject({ kind: 'ready', eventCount: 1, truncated: false, cap: 500 });
  });

  it('reads a forbidden response as forbidden and any other failure as an error', async () => {
    jobEvents.mockRejectedValueOnce(Object.assign(new Error('forbidden'), { status: 403 }));
    const forbidden = renderTimeline(COMPLETED);
    await waitFor(() => expect(forbidden.result.current.kind).toBe('forbidden'));

    jobEvents.mockRejectedValueOnce(new Error('boom'));
    const failed = renderTimeline(COMPLETED);
    await waitFor(() => expect(failed.result.current.kind).toBe('error'));
  });

  it('polls an in-flight job at the step events interval', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    jobEvents.mockResolvedValue(page([]));
    renderTimeline(RUNNING);
    await waitFor(() => expect(jobEvents).toHaveBeenCalledTimes(1));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STEP_EVENTS_POLL_MS);
    });
    await waitFor(() => expect(jobEvents).toHaveBeenCalledTimes(2));
  });

  it('refetches a completed job while a step still reads running, then stops once it settles', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const started = event({ status: 'running' });
    const finished = event({
      id: 'e-2',
      occurredAt: '2026-09-16T12:00:05.000Z',
      recordedAt: '2026-09-16T12:00:05.000Z',
    });
    jobEvents.mockResolvedValueOnce(page([started])).mockResolvedValue(page([started, finished]));
    renderTimeline(COMPLETED);
    await waitFor(() => expect(jobEvents).toHaveBeenCalledTimes(1));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STEP_EVENTS_POLL_MS);
    });
    await waitFor(() => expect(jobEvents).toHaveBeenCalledTimes(2));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STEP_EVENTS_POLL_MS * 2);
    });
    expect(jobEvents).toHaveBeenCalledTimes(2);
  });

  it('does not refetch a completed job whose steps settled', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    jobEvents.mockResolvedValue(page([event()]));
    renderTimeline(COMPLETED);
    await waitFor(() => expect(jobEvents).toHaveBeenCalledTimes(1));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STEP_EVENTS_POLL_MS * 2);
    });
    expect(jobEvents).toHaveBeenCalledTimes(1);
  });

  it('stops refetching a step that never settles once the grace window closes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    jobEvents.mockResolvedValue(page([event({ status: 'running' })]));
    renderTimeline(COMPLETED);
    await waitFor(() => expect(jobEvents).toHaveBeenCalledTimes(1));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STEP_TAIL_GRACE_MS + STEP_EVENTS_POLL_MS);
    });
    const callsAtClose = jobEvents.mock.calls.length;
    expect(callsAtClose).toBeGreaterThan(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STEP_EVENTS_POLL_MS * 2);
    });
    expect(jobEvents).toHaveBeenCalledTimes(callsAtClose);
  });

  it('does not poll an ended job whose open step reads stopped', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    jobEvents.mockResolvedValue(page([event({ status: 'running' })]));
    renderTimeline({ inFlight: false, phase: 'ABORTED' });
    await waitFor(() => expect(jobEvents).toHaveBeenCalledTimes(1));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STEP_EVENTS_POLL_MS * 2);
    });
    expect(jobEvents).toHaveBeenCalledTimes(1);
  });

  it('keeps polling after the job leaves flight while a step still reads running', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    jobEvents.mockResolvedValue(page([event({ status: 'running' })]));
    const { rerender } = renderTimeline(RUNNING);
    await waitFor(() => expect(jobEvents).toHaveBeenCalledTimes(1));
    const callsBefore = jobEvents.mock.calls.length;
    rerender({ current: COMPLETED });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STEP_EVENTS_POLL_MS);
    });
    await waitFor(() => expect(jobEvents).toHaveBeenCalledTimes(callsBefore + 1));
  });
});
