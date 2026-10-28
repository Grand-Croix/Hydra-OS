import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { STEP_STATUS, StepIcon, stepVisualStatus } from '../step-icon';

describe('StepIcon', () => {
  it('states its status as a word for screen readers', () => {
    render(<StepIcon status="failed" />);
    expect(screen.getByText('Failed')).toHaveClass('sr-only');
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
  });
});
