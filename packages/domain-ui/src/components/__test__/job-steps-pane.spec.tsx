import type { LifecycleJobEvent } from '@repo/api-client';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { foldJobTimeline, type JobTimelineState } from '../../hooks/saga-timeline';
import {
  JOB_EVENTS_UNAVAILABLE_MESSAGE,
  JobStepsPane,
  NO_JOB_EVENTS_ACCESS_MESSAGE,
  RECORDED_SAGAS_NOTE,
} from '../job-steps-pane';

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

const ready = (events: LifecycleJobEvent[]): JobTimelineState => ({
  kind: 'ready',
  timeline: foldJobTimeline(events, 'completed'),
  eventCount: events.length,
  truncated: false,
  cap: 500,
});

describe('JobStepsPane', () => {
  it('shows the access message for a viewer without the history gate', () => {
    render(<JobStepsPane state={{ kind: 'forbidden' }} />);
    expect(screen.getByText(NO_JOB_EVENTS_ACCESS_MESSAGE)).toBeInTheDocument();
  });

  it('shows a skeleton while the events load', () => {
    const { container } = render(<JobStepsPane state={{ kind: 'loading' }} />);
    expect(container.firstElementChild).toHaveClass('h-40');
  });

  it('states a failed load in an alert', () => {
    render(<JobStepsPane state={{ kind: 'error' }} />);
    expect(screen.getByRole('alert')).toHaveTextContent(JOB_EVENTS_UNAVAILABLE_MESSAGE);
  });

  it('shows the recorded-sagas note when a job has no step events', () => {
    render(<JobStepsPane state={ready([])} />);
    expect(screen.getByText(/No step events were recorded for this job\./)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(RECORDED_SAGAS_NOTE.slice(0, 40)))).toBeInTheDocument();
  });

  it('counts enrichment jobs among the sagas that record steps', () => {
    expect(RECORDED_SAGAS_NOTE).toMatch(/enrichment jobs/);
  });

  it('lets the caller replace the note that follows the no-events sentence', () => {
    render(<JobStepsPane state={ready([])} emptyNote="The zone controller has not started this attempt yet." />);
    expect(screen.getByText(/The zone controller has not started this attempt yet\./)).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(RECORDED_SAGAS_NOTE.slice(0, 40)))).not.toBeInTheDocument();
  });

  it('renders the timeline once the events are ready', () => {
    render(<JobStepsPane state={ready([event()])} />);
    expect(screen.getByText('set_boot_order')).toBeInTheDocument();
  });
});
