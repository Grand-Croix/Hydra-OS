import {
  foldSagaTimeline,
  SAGA_PLAN_STEP_NAME,
  type SagaJobState,
  type SagaPlanManifest,
  type TimelineEvent,
} from '@repo/utils';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axisTicks, SagaTimelineOverview, serialTickOffsets } from '../saga-timeline-overview';

const at = (seconds: number) => new Date(Date.UTC(2026, 9, 3, 12, 0, seconds)).toISOString();

const event = (over: Partial<TimelineEvent> = {}): TimelineEvent => ({
  sagaName: 'enrich_via_pxe',
  stepName: 'power_off',
  operation: null,
  eventType: 'stage_changed',
  status: 'complete',
  result: null,
  error: null,
  attempt: 0,
  occurredAt: at(0),
  recordedAt: at(0),
  origin: 'bridge',
  deadlineAtMs: null,
  ...over,
});

const ran = (stepName: string, start: number, end: number) => [
  event({ stepName, status: 'running', occurredAt: at(start), recordedAt: at(start) }),
  event({ stepName, occurredAt: at(end), recordedAt: at(end) }),
];

const manifest: SagaPlanManifest = {
  steps: [
    { step_name: 'power_off', operation: 'Power off server', group: 'power_cycle' },
    { step_name: 'wait_for_dhcp_offer', operation: 'Wait for a DHCP request', group: 'network_boot' },
  ],
};

function runOf(events: TimelineEvent[], jobState: SagaJobState) {
  const planRow = event({ stepName: SAGA_PLAN_STEP_NAME, status: 'running' });
  const run = foldSagaTimeline([planRow, ...events], { jobState, readManifest: () => manifest }).runs[0];
  if (run === undefined) throw new Error('no run');
  return run;
}

const finished = () => runOf([...ran('power_off', 0, 10), ...ran('wait_for_dhcp_offer', 11, 120)], 'completed');

const hover = (element: HTMLElement) => {
  fireEvent.pointerEnter(element);
  fireEvent.mouseEnter(element);
  fireEvent.mouseMove(element);
};

afterEach(() => localStorage.clear());

describe('SagaTimelineOverview', () => {
  it('folds the timeline to its header and remembers the choice', () => {
    const draw = () => (
      <SagaTimelineOverview run={finished()} now={Date.parse(at(120))} selectedStepKey={null} onSelectStep={vi.fn()} />
    );
    const { unmount } = render(draw());
    fireEvent.click(screen.getByRole('button', { name: 'Hide the timeline' }));
    expect(screen.getByText('Power cycle')).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Show the timeline' })).toHaveAttribute('aria-expanded', 'false');
    unmount();
    render(draw());
    expect(screen.getByText('Power cycle')).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Show the timeline' }));
    expect(screen.getByText('Power cycle')).toBeVisible();
  });

  it('draws one lane per group with a button per execution that links its step', () => {
    const onSelectStep = vi.fn();
    const { container } = render(
      <SagaTimelineOverview
        run={finished()}
        now={Date.parse(at(120))}
        selectedStepKey={null}
        onSelectStep={onSelectStep}
      />,
    );
    expect(screen.getByText('Power cycle')).toBeInTheDocument();
    expect(screen.getByText('Network boot')).toBeInTheDocument();
    expect(Array.from(container.querySelectorAll('[data-lane-count]'), (count) => count.textContent)).toEqual([
      '1 step',
      '1 step',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Power off server, 10.0 s' }));
    expect(onSelectStep).toHaveBeenCalledWith('enrich_via_pxe:power_off');
  });

  it('marks the selected step', () => {
    render(
      <SagaTimelineOverview
        run={finished()}
        now={Date.parse(at(120))}
        selectedStepKey="enrich_via_pxe:wait_for_dhcp_offer"
        onSelectStep={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /^Wait for a DHCP request/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^Power off server/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('adds a serial lane with one tick per occupied bin, and none without a device', () => {
    const run = finished();
    const start = Date.parse(at(0));
    const { container, unmount } = render(
      <SagaTimelineOverview
        run={run}
        now={start + 120_000}
        serialTimes={[start + 1_000, start + 1_100, start + 60_000]}
        selectedStepKey={null}
        onSelectStep={vi.fn()}
      />,
    );
    expect(screen.getByText('Serial')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-serial-tick]')).toHaveLength(2);
    unmount();
    render(<SagaTimelineOverview run={run} now={start + 120_000} selectedStepKey={null} onSelectStep={vi.fn()} />);
    expect(screen.queryByText('Serial')).not.toBeInTheDocument();
  });

  it('draws the now line and the budget track only while the run is running', () => {
    const start = Date.parse(at(11));
    const running = runOf(
      [...ran('power_off', 0, 10), event({ stepName: 'wait_for_dhcp_offer', status: 'running', occurredAt: at(11) })],
      'open',
    );
    const { container } = render(
      <SagaTimelineOverview run={running} now={start + 30_000} selectedStepKey={null} onSelectStep={vi.fn()} />,
    );
    expect(container.querySelectorAll('[data-now]').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-bar="budget"]')).toHaveLength(1);
  });

  it('cuts adjacent steps on a lane apart and counts the steps in each lane', () => {
    const run = foldSagaTimeline([...ran('power_off', 0, 10), ...ran('verify_power_off', 10, 20)], {
      jobState: 'completed',
      readManifest: () => null,
    }).runs[0];
    if (run === undefined) throw new Error('no run');
    const { container } = render(
      <SagaTimelineOverview run={run} now={Date.parse(at(20))} selectedStepKey={null} onSelectStep={vi.fn()} />,
    );
    const segments = container.querySelectorAll('[data-step-segment]');
    expect(segments).toHaveLength(2);
    segments.forEach((segment) => expect(segment).toHaveClass('border-r', 'border-background'));
    expect(container.querySelector('[data-lane-count]')).toHaveTextContent('2 steps');
  });

  it('names the step, its duration and its status when a segment is hovered', async () => {
    render(
      <SagaTimelineOverview run={finished()} now={Date.parse(at(120))} selectedStepKey={null} onSelectStep={vi.fn()} />,
    );
    hover(screen.getByRole('button', { name: /Power off server/ }));
    expect(await screen.findByText(/^Power off server · .+ · Done$/)).toBeInTheDocument();
  });

  it('numbers the attempts of a retried step in its segment tooltips', async () => {
    const run = runOf(
      [
        event({ status: 'running', occurredAt: at(0), recordedAt: at(0) }),
        event({ status: 'failed', error: 'still on', occurredAt: at(4), recordedAt: at(4) }),
        event({ status: 'running', attempt: 1, occurredAt: at(5), recordedAt: at(5) }),
        event({ attempt: 1, occurredAt: at(10), recordedAt: at(10) }),
      ],
      'completed',
    );
    render(<SagaTimelineOverview run={run} now={Date.parse(at(10))} selectedStepKey={null} onSelectStep={vi.fn()} />);
    const [first, second] = screen.getAllByRole('button', { name: /^Power off server/ });
    if (first === undefined || second === undefined) throw new Error('expected two attempts');
    hover(second);
    expect(await screen.findByText(/^Power off server · 5\.0 s · Done · attempt 2$/)).toBeInTheDocument();
    hover(first);
    expect(await screen.findByText(/^Power off server · 4\.0 s · Retried · attempt 1$/)).toBeInTheDocument();
  });
});

describe('SagaTimelineOverview live drawing', () => {
  it('labels half-minute ticks with their seconds', () => {
    const run = runOf([...ran('power_off', 0, 100), ...ran('wait_for_dhcp_offer', 100, 200)], 'completed');
    const { container } = render(
      <SagaTimelineOverview run={run} now={Date.parse(at(200))} selectedStepKey={null} onSelectStep={vi.fn()} />,
    );
    const ticks = Array.from(
      container.querySelectorAll('[aria-hidden] > span.relative > span'),
      (tick) => tick.textContent,
    );
    expect(ticks).toEqual(['0', '30s', '1m', '1m 30s', '2m', '2m 30s', '3m']);
  });

  it('glides the running bar and the now line and leaves finished bars still', () => {
    const run = runOf(
      [
        ...ran('power_off', 0, 10),
        event({ stepName: 'wait_for_dhcp_offer', status: 'running', occurredAt: at(11), recordedAt: at(11) }),
      ],
      'open',
    );
    const { container } = render(
      <SagaTimelineOverview run={run} now={Date.parse(at(30))} selectedStepKey={null} onSelectStep={vi.fn()} />,
    );
    expect(screen.getByRole('button', { name: /^Wait for a DHCP request/ })).toHaveClass('transition-[left,width]');
    expect(screen.getByRole('button', { name: /^Power off server/ })).not.toHaveClass('transition-[left,width]');
    container.querySelectorAll('[data-now]').forEach((line) => expect(line).toHaveClass('transition-[left,width]'));
  });

  it('redraws the running segment and the now line only when the axis rescales', () => {
    const run = runOf(
      [event({ stepName: 'wait_for_dhcp_offer', status: 'running', occurredAt: at(0), recordedAt: at(0) })],
      'open',
    );
    const draw = (seconds: number) => (
      <SagaTimelineOverview run={run} now={Date.parse(at(seconds))} selectedStepKey={null} onSelectStep={vi.fn()} />
    );
    const { container, rerender } = render(draw(40));
    const segment = screen.getByRole('button', { name: /^Wait for a DHCP request/ });
    const line = container.querySelector('[data-now]');
    rerender(draw(41));
    expect(screen.getByRole('button', { name: /^Wait for a DHCP request/ })).toBe(segment);
    expect(container.querySelector('[data-now]')).toBe(line);
    rerender(draw(55));
    expect(screen.getByRole('button', { name: /^Wait for a DHCP request/ })).not.toBe(segment);
    expect(container.querySelector('[data-now]')).not.toBe(line);
  });

  it('counts a running segment in whole seconds', () => {
    const run = runOf(
      [event({ stepName: 'wait_for_dhcp_offer', status: 'running', occurredAt: at(11), recordedAt: at(11) })],
      'open',
    );
    render(
      <SagaTimelineOverview run={run} now={Date.parse(at(23)) + 400} selectedStepKey={null} onSelectStep={vi.fn()} />,
    );
    expect(screen.getByRole('button', { name: 'Wait for a DHCP request, 12s' })).toBeInTheDocument();
  });
});

describe('axisTicks', () => {
  it('keeps at most eight ticks on a round step', () => {
    expect(axisTicks({ startMs: 0, spanMs: 250_000 })).toEqual([0, 60, 120, 180, 240]);
    expect(axisTicks({ startMs: 0, spanMs: 120_000 })).toEqual([0, 30, 60, 90, 120]);
  });

  it('keeps at most eight ticks when the span ends on a step', () => {
    expect(axisTicks({ startMs: 0, spanMs: 240_000 })).toEqual([0, 60, 120, 180, 240]);
  });

  it('keeps at most eight ticks on whole hours for a run longer than eight hours', () => {
    expect(axisTicks({ startMs: 0, spanMs: 57_600_000 })).toEqual([0, 10_800, 21_600, 32_400, 43_200, 54_000]);
  });
});

describe('serialTickOffsets', () => {
  it('drops lines outside the axis', () => {
    expect(serialTickOffsets([-5, 500, 130_000], { startMs: 0, spanMs: 120_000 })).toEqual([0]);
  });
});
