import type { LifecycleJobEvent } from '@repo/api-client';
import { aggregateStatus, BOOT_CODES, type SagaJobState } from '@repo/utils';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { foldJobTimeline } from '../../hooks/saga-timeline';
import { DeadlineCountdown, SagaStepTimeline, type SagaStepTimelineProps } from '../saga-step-timeline';
import { stepStatusLabel } from '../step-icon';

const at = (seconds: number) => new Date(Date.UTC(2026, 9, 3, 12, 0, seconds)).toISOString();

const event = (over: Partial<LifecycleJobEvent> = {}): LifecycleJobEvent => ({
  id: 'e',
  sagaName: 'enrich_via_pxe',
  stepName: 'power_off',
  operation: null,
  eventType: 'stage_changed',
  status: 'complete',
  result: null,
  error: null,
  attempt: 0,
  deadlineAtMs: null,
  warning: null,
  occurredAt: at(0),
  recordedAt: at(0),
  origin: 'bridge',
  ...over,
});

const ran = (
  stepName: string,
  start: number,
  end: number,
  { status = 'complete', ...over }: Partial<LifecycleJobEvent> = {},
) => [
  event({ ...over, stepName, status: 'running', occurredAt: at(start), recordedAt: at(start) }),
  event({ ...over, stepName, status, occurredAt: at(end), recordedAt: at(end) }),
];

const plan = (...steps: Array<[string, string]>) =>
  event({
    stepName: '__plan__',
    status: 'running',
    result: { steps: steps.map(([step_name, group]) => ({ step_name, operation: null, group })) },
  });

function renderTimeline(
  events: LifecycleJobEvent[],
  jobState: SagaJobState = 'open',
  props: Partial<SagaStepTimelineProps> = {},
) {
  return render(<SagaStepTimeline timeline={foldJobTimeline(events, jobState)} {...props} />);
}

const hover = (element: HTMLElement) => {
  fireEvent.pointerEnter(element);
  fireEvent.mouseEnter(element);
  fireEvent.mouseMove(element);
};

afterEach(() => vi.useRealTimers());

describe('DeadlineCountdown', () => {
  it('reads its end time from the deadline and states it as the dateTime', () => {
    const deadline = Date.now() + 90_000;
    const { container } = render(<DeadlineCountdown deadlineAtMs={deadline} />);
    expect(container.querySelector('time')?.getAttribute('datetime')).toBe(new Date(deadline).toISOString());
    expect(container.querySelector('time')?.textContent).toMatch(/left$/);
  });
});

describe('SagaStepTimeline', () => {
  it('states the done count and the status of a planned run', () => {
    renderTimeline([
      plan(['power_off', 'power_cycle'], ['wait_for_dhcp_offer', 'network_boot']),
      ...ran('power_off', 1, 3),
    ]);
    expect(screen.getByText(/^1 of 2 steps/)).toBeInTheDocument();
    expect(screen.getByText('Running', { selector: 'div' })).toBeInTheDocument();
  });

  it('folds a finished group and opens the group that holds the running step', () => {
    renderTimeline([
      plan(
        ['power_off', 'power_cycle'],
        ['wait_for_dhcp_offer', 'network_boot'],
        ['wait_for_ipxe_chain', 'network_boot'],
      ),
      ...ran('power_off', 1, 2),
      event({ stepName: 'wait_for_dhcp_offer', status: 'running', occurredAt: at(3) }),
    ]);
    expect(screen.getByRole('button', { name: /Power cycle/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: /Network boot/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows one pip per step on each group header, colored by the step status', () => {
    renderTimeline([
      plan(
        ['power_off', 'power_cycle'],
        ['verify_power_off', 'power_cycle'],
        ['wait_for_dhcp_offer', 'network_boot'],
        ['wait_for_ipxe_chain', 'network_boot'],
      ),
      ...ran('power_off', 1, 2),
      ...ran('verify_power_off', 3, 4),
      event({ stepName: 'wait_for_dhcp_offer', status: 'running', occurredAt: at(5), recordedAt: at(5) }),
    ]);
    const pips = (name: RegExp) => Array.from(screen.getByRole('button', { name }).querySelectorAll('[data-step-pip]'));
    const states = (name: RegExp) => pips(name).map((pip) => pip.getAttribute('data-step-pip'));
    expect(screen.getByRole('button', { name: /Power cycle/ })).toHaveAttribute('aria-expanded', 'false');
    expect(states(/Power cycle/)).toEqual(['complete', 'complete']);
    expect(states(/Network boot/)).toEqual(['running', 'upcoming']);
    const [done] = pips(/Power cycle/);
    const [running, upcoming] = pips(/Network boot/);
    expect(done).toHaveClass('bg-status-online');
    expect(running).toHaveClass('bg-status-info');
    expect(upcoming).toHaveClass('border', 'border-text-dim');
  });

  it('folds a skipped group closed, counts its skips and draws its pips hollow', () => {
    // the fold never emits skipped; a producer with a skip semantic sets it on the steps of a group
    const timeline = foldJobTimeline(
      [
        plan(['power_off', 'power_cycle'], ['enroll', 'network_boot'], ['register', 'network_boot']),
        ...ran('power_off', 1, 2),
      ],
      'completed',
    );
    for (const run of timeline.runs) {
      for (const group of run.groups) {
        if (group.id !== 'network_boot') continue;
        group.steps.forEach((step) => (step.status = 'skipped'));
        group.status = aggregateStatus(group.steps);
      }
    }
    render(<SagaStepTimeline timeline={timeline} />);
    const header = screen.getByRole('button', { name: /Network boot/ });
    expect(header).toHaveAttribute('aria-expanded', 'false');
    expect(header).toHaveTextContent('2 skipped');
    expect(within(header).getByText(/^Skipped — /)).toHaveClass('sr-only');
    header.querySelectorAll('[data-step-pip]').forEach((pip) => {
      expect(pip).toHaveAttribute('data-step-pip', 'skipped');
      expect(pip).toHaveClass('border', 'border-text-muted');
    });
  });

  it('names the step and explains its status when a pip is hovered', async () => {
    renderTimeline([
      plan(['power_off', 'power_cycle'], ['wait_for_dhcp_offer', 'network_boot']),
      ...ran('power_off', 1, 2),
    ]);
    const [pip] = screen.getByRole('button', { name: /Network boot/ }).querySelectorAll('[data-step-pip]');
    if (!(pip instanceof HTMLElement)) throw new Error('no pip');
    hover(pip);
    expect(
      await screen.findByText('wait_for_dhcp_offer · Upcoming — not started yet; waits for the earlier steps'),
    ).toBeVisible();
  });

  it('explains the run status when its badge is hovered or focused', async () => {
    renderTimeline([plan(['power_off', 'power_cycle']), ...ran('power_off', 1, 2)], 'ended');
    const badge = screen.getByText('Stopped', { selector: 'div' });
    expect(badge).toHaveAttribute('tabindex', '0');
    hover(badge);
    expect(await screen.findByText(stepStatusLabel('stopped'))).toBeVisible();
  });

  it('keeps a group it opened open after its steps finish and opens the next one', () => {
    const steps = plan(['power_off', 'power_cycle'], ['wait_for_dhcp_offer', 'network_boot']);
    const { rerender } = renderTimeline([
      steps,
      event({ stepName: 'power_off', status: 'running', occurredAt: at(1), recordedAt: at(1) }),
    ]);
    expect(screen.getByRole('button', { name: /Power cycle/ })).toHaveAttribute('aria-expanded', 'true');
    rerender(
      <SagaStepTimeline
        timeline={foldJobTimeline(
          [
            steps,
            ...ran('power_off', 1, 2),
            event({ stepName: 'wait_for_dhcp_offer', status: 'running', occurredAt: at(3), recordedAt: at(3) }),
          ],
          'open',
        )}
      />,
    );
    expect(screen.getByRole('button', { name: /Power cycle/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /Network boot/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps counting a running run across the gap between two steps', () => {
    vi.useFakeTimers({ now: Date.parse(at(20)) });
    renderTimeline([
      plan(['power_off', 'power_cycle'], ['verify_power_off', 'power_cycle']),
      ...ran('power_off', 0, 10),
    ]);
    expect(screen.getByText('1 of 2 steps · 20s')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(2_000));
    expect(screen.getByText('1 of 2 steps · 22s')).toBeInTheDocument();
  });

  it('marks the run header for a scroller to pin and keeps folded rows inside their fold', () => {
    const { container } = renderTimeline([
      plan(['power_off', 'power_cycle'], ['wait_for_dhcp_offer', 'network_boot']),
      ...ran('power_off', 1, 2),
    ]);
    expect(container.querySelector('[data-run-header]')).toHaveTextContent(/^Steps/);
    expect(screen.getByRole('button', { name: /Network boot/ })).toHaveAttribute('aria-expanded', 'false');
    const panels = container.querySelectorAll('.pl-4');
    expect(panels.length).toBeGreaterThan(0);
    panels.forEach((panel) => expect(panel).toHaveClass('relative'));
  });

  it('expands and collapses every group from the header', () => {
    renderTimeline([
      plan(['power_off', 'power_cycle'], ['wait_for_dhcp_offer', 'network_boot']),
      ...ran('power_off', 1, 2),
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getByRole('button', { name: /Power cycle/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /Network boot/ })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(screen.getByRole('button', { name: /Power cycle/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens a folded group when one of its steps is selected', () => {
    const timeline = foldJobTimeline(
      [
        plan(['power_off', 'power_cycle'], ['power_on', 'power_cycle'], ['wait_for_dhcp_offer', 'network_boot']),
        ...ran('power_off', 1, 2),
        ...ran('power_on', 3, 4),
        ...ran('wait_for_dhcp_offer', 5, 6),
      ],
      'completed',
    );
    const onSelectStep = vi.fn();
    const { rerender } = render(
      <SagaStepTimeline timeline={timeline} selectedStepKey="enrich_via_pxe:power_off" onSelectStep={onSelectStep} />,
    );
    const group = () => screen.getByRole('button', { name: /Power cycle/ });
    expect(group()).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(group());
    expect(group()).toHaveAttribute('aria-expanded', 'false');
    rerender(
      <SagaStepTimeline timeline={timeline} selectedStepKey="enrich_via_pxe:power_on" onSelectStep={onSelectStep} />,
    );
    expect(group()).toHaveAttribute('aria-expanded', 'true');
  });

  it('announces the running step in a live region', () => {
    renderTimeline([
      plan(['power_off', 'power_cycle'], ['wait_for_dhcp_offer', 'network_boot']),
      ...ran('power_off', 1, 2),
      event({ stepName: 'wait_for_dhcp_offer', status: 'running', occurredAt: at(3) }),
    ]);
    expect(screen.getByRole('status')).toHaveTextContent('Step 2 of 2 running: wait_for_dhcp_offer');
  });

  it('renders a run without a manifest as one flat list', () => {
    renderTimeline([...ran('power_off', 1, 2), ...ran('power_on', 3, 4)], 'completed');
    expect(screen.getByText(/^2 steps/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Expand all' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('All 2 steps done');
  });

  it('keeps a rewind in one run with an attempts chip and a re-run note', () => {
    renderTimeline(
      [
        ...ran('power_off', 0, 1),
        ...ran('verify_power_off', 2, 3, { status: 'failed' }),
        ...ran('power_off', 4, 5),
        ...ran('verify_power_off', 6, 7, { attempt: 1 }),
      ],
      'completed',
    );
    expect(screen.getAllByRole('region')).toHaveLength(1);
    expect(screen.getByText('2 attempts')).toBeInTheDocument();
    expect(screen.getByText('ran twice')).toBeInTheDocument();
  });

  it('shows a stopped step and the steps after it as not run for a cancelled job', () => {
    renderTimeline(
      [
        plan(['wait_for_ipxe_chain', 'network_boot'], ['wait_for_live_contact', 'network_boot']),
        event({ stepName: 'wait_for_ipxe_chain', status: 'running', occurredAt: at(5) }),
      ],
      'ended',
    );
    expect(screen.getByText('Stopped', { selector: 'div' })).toBeInTheDocument();
    expect(screen.getByText('not run')).toBeInTheDocument();
  });

  it('names each run by its saga when the job ran two', () => {
    renderTimeline(
      [...ran('power_on', 0, 1, { sagaName: 'power_on' }), ...ran('power_off', 2, 3, { sagaName: 'provision' })],
      'completed',
    );
    expect(screen.getByRole('region', { name: 'power_on' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'provision' })).toBeInTheDocument();
  });

  it('keeps the rows of a folded group inert until the group opens', () => {
    renderTimeline(
      [plan(['power_off', 'power_cycle'], ['wait_for_dhcp_offer', 'network_boot']), ...ran('power_off', 1, 2)],
      'open',
      { onSelectStep: vi.fn() },
    );
    const row = screen.getByText('power_off').closest('button');
    if (row === null) throw new Error('no row');
    expect(row.closest('[inert]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Power cycle/ }));
    expect(row.closest('[inert]')).toBeNull();
  });

  it('defers only the newest run to the focus block', () => {
    const result = {
      reason: { code: 'PXE-110', stage: 'chain', detail: 'The zone controller heard the NIC and refused it.' },
    };
    renderTimeline(
      [
        ...ran('wait_for_dhcp_offer', 0, 19, { status: 'failed', result }),
        event({ stepName: '__plan__', status: 'failed', error: 'PXE-110', occurredAt: at(20), recordedAt: at(20) }),
        ...ran('wait_for_dhcp_offer', 30, 49, { status: 'failed', result }),
      ],
      'ended',
      { focusShown: true },
    );
    const [first, last] = screen.getAllByRole('region');
    if (first === undefined || last === undefined) throw new Error('no runs');
    expect(within(first).getByText(BOOT_CODES['PXE-110'].remedy)).toBeInTheDocument();
    expect(within(first).queryByText('The reason is shown above.')).not.toBeInTheDocument();
    expect(within(last).getByText('The reason is shown above.')).toBeInTheDocument();
    expect(within(last).queryByText(BOOT_CODES['PXE-110'].remedy)).not.toBeInTheDocument();
  });

  it('notes truncation', () => {
    renderTimeline([...ran('power_off', 0, 1)], 'completed', { truncated: true, cap: 500 });
    expect(screen.getByText('Showing the first 500 events; newer events are omitted.')).toBeInTheDocument();
  });

  it('counts down on a running step that published a deadline', () => {
    const deadline = Date.now() + 150_000;
    const { container } = renderTimeline([
      event({
        stepName: 'wait_for_ipxe_chain',
        status: 'running',
        occurredAt: new Date().toISOString(),
        deadlineAtMs: deadline,
      }),
    ]);
    expect(screen.getByText(/ left · deadline/)).toBeInTheDocument();
    expect(container.querySelector(`time[datetime="${new Date(deadline).toISOString()}"]`)).not.toBeNull();
  });
});
