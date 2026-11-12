// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppSidebar, SECTIONS } from './app-sidebar';

vi.mock('@/lib/api', () => ({
  tsr: { listAppLinks: { useQuery: () => ({ data: undefined }) } },
}));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useLocation: () => ({ pathname: '/fleet' }),
}));

describe('collapsed rail tooltips', () => {
  afterEach(cleanup);

  // The rail is 48px wide and clips its overflow, so a tooltip rendered inside it is never seen.
  it.each([...SECTIONS.map((s) => s.title), 'Apps'])('shows %s beside its icon, outside the clipping rail', (title) => {
    render(<AppSidebar open={false} setOpen={() => {}} />);
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.pointerEnter(screen.getByRole('button', { name: title }));

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.textContent).toBe(title);
    expect(nav.contains(tooltip)).toBe(false);
    expect(tooltip.className).toContain('fixed');
  });

  it('hides the tooltip once the pointer leaves the icon', () => {
    render(<AppSidebar open={false} setOpen={() => {}} />);
    const button = screen.getByRole('button', { name: 'Environment' });

    fireEvent.pointerEnter(button);
    fireEvent.pointerLeave(button);

    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows the tooltip on keyboard focus too', () => {
    render(<AppSidebar open={false} setOpen={() => {}} />);

    fireEvent.focus(screen.getByRole('button', { name: 'Testing' }));

    expect(screen.getByRole('tooltip').textContent).toBe('Testing');
  });
});
