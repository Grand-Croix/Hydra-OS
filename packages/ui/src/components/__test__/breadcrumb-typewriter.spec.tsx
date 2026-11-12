// The typing cursor shows while the breadcrumb types itself out and is removed once the last crumb is fully typed.
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...props }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useLocation: ({ select }: { select?: (location: { pathname: string }) => unknown } = {}) =>
    select ? select({ pathname: '/deployments' }) : { pathname: '/deployments' },
}));

import { BreadcrumbTypewriter } from '../breadcrumb-typewriter';

const crumbs = [
  { id: 'rentals', label: 'My Rentals', path: '/rentals', muted: true },
  { id: 'deployments', label: 'Deployments' },
];
const fullLength = '/ My Rentals / Deployments'.length;

function advanceChars(n: number) {
  for (let i = 0; i < n; i++) {
    act(() => {
      vi.advanceTimersByTime(30);
    });
  }
}

describe('BreadcrumbTypewriter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the cursor while typing', () => {
    const { container } = render(<BreadcrumbTypewriter crumbs={crumbs} />);
    advanceChars(fullLength - 3);
    expect(container.querySelectorAll('[data-slot="crumb-cursor"]')).toHaveLength(1);
  });

  it('removes the cursor once the last crumb is fully typed', () => {
    const { container } = render(<BreadcrumbTypewriter crumbs={crumbs} />);
    advanceChars(fullLength + 5);
    expect(container.textContent).toContain('Deployments');
    expect(container.querySelector('[data-slot="crumb-cursor"]')).toBeNull();
  });
});
