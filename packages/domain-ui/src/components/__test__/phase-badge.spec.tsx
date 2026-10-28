import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PhaseBadge } from '../job-history-columns';

describe('PhaseBadge', () => {
  it.each([
    ['COMPLETED', 'text-status-online'],
    ['FAILED', 'text-status-offline'],
    ['RUNNING', 'text-status-info'],
    ['AWAITING_PHONE_HOME', 'text-status-info'],
    ['ABORTED', 'text-text-muted'],
    ['REQUESTED', 'text-text-muted'],
  ])('paints %s with a badge variant', (phase, token) => {
    render(<PhaseBadge phase={phase} />);
    expect(screen.getByText(phase)).toHaveClass(token);
  });
});
