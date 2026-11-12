import { TIMELINE_STATUSES } from '@repo/utils';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PIP_CLASS } from '../saga-step-timeline';
import { STEP_STATUS, StepIcon, stepStatusLabel, stepVisualStatus, type StepVisualStatus } from '../step-icon';

const hover = (element: HTMLElement) => {
  fireEvent.pointerEnter(element);
  fireEvent.mouseEnter(element);
  fireEvent.mouseMove(element);
};

// the popup is the one copy of the label that is not the screen reader's
const findTooltip = (label: string) => screen.findByText(label, { selector: ':not(.sr-only)' });

describe('STEP_STATUS', () => {
  it('gives every status a word and a one-sentence meaning', () => {
    for (const [status, visual] of Object.entries(STEP_STATUS)) {
      expect(visual.word, status).not.toBe('');
      expect(visual.meaning, status).not.toBe('');
      expect(stepStatusLabel(status)).toBe(`${visual.word} — ${visual.meaning}`);
    }
  });

  it('covers every TimelineStatus in both STEP_STATUS and PIP_CLASS', () => {
    for (const status of TIMELINE_STATUSES) {
      expect(STEP_STATUS, `STEP_STATUS missing "${status}"`).toHaveProperty(status);
      expect(PIP_CLASS, `PIP_CLASS missing "${status}"`).toHaveProperty(status);
    }
  });
});

describe('StepIcon', () => {
  it('states its status as a word for screen readers', () => {
    render(<StepIcon status="failed" />);
    expect(screen.getByText(/^Failed — /)).toHaveClass('sr-only');
  });

  it('tells the tooltip and the screen reader the same words', async () => {
    const { container } = render(<StepIcon status="not_run" />);
    const trigger = container.firstElementChild;
    if (!(trigger instanceof HTMLElement)) throw new Error('no trigger');
    const spoken = screen.getByText(stepStatusLabel('not_run'));
    expect(spoken).toHaveClass('sr-only');
    hover(trigger);
    const tooltip = await findTooltip(spoken.textContent ?? '');
    expect(tooltip).toHaveTextContent('Not run — the run ended before this step was reached');
    expect(tooltip).not.toHaveClass('sr-only');
  });

  it('opens its tooltip from the keyboard', async () => {
    const { container } = render(<StepIcon status="upcoming" />);
    const trigger = container.firstElementChild;
    if (!(trigger instanceof HTMLElement)) throw new Error('no trigger');
    expect(trigger).toHaveAttribute('tabindex', '0');
    trigger.focus();
    fireEvent.focus(trigger);
    expect(await findTooltip(stepStatusLabel('upcoming'))).toBeVisible();
  });

  it('draws a deliberate skip with its own grey glyph, apart from the stopped box', () => {
    const { container } = render(<StepIcon status="skipped" />);
    expect(container.querySelector('svg')).toHaveClass('lucide-circle-slash', 'text-text-muted');
    expect(STEP_STATUS.skipped.icon).not.toBe(STEP_STATUS.stopped.icon);
    expect(screen.getByText('Skipped — deliberately not run; see its row for the reason')).toHaveClass('sr-only');
  });

  it('leaves the focus stop to the button it sits in', () => {
    const { container } = render(<StepIcon status="complete" focusable={false} />);
    expect(container.firstElementChild).not.toHaveAttribute('tabindex');
  });

  it('colors through the status tokens', () => {
    const { container } = render(<StepIcon status="complete" />);
    expect(container.querySelector('svg')).toHaveClass('text-status-online');
  });

  it('spins the running icon whatever the motion preference', () => {
    const { container } = render(<StepIcon status="running" />);
    expect(container.querySelector('svg')).toHaveClass('animate-spin');
    expect(container.querySelector('svg')?.getAttribute('class')).not.toMatch(/motion-safe:/);
  });

  it('reads the commissioning pending status as not started and an unknown status as upcoming', () => {
    expect(stepVisualStatus('pending')).toBe('pending');
    expect(STEP_STATUS.pending.className).toBe('text-text-dim');
    expect(stepVisualStatus('blocked')).toBe('upcoming');
    const unknown: StepVisualStatus = stepVisualStatus('blocked');
    expect(stepStatusLabel('blocked')).toBe(stepStatusLabel(unknown));
  });
});
