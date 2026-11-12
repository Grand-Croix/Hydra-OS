import { render, screen } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { describe, expect, it, vi } from 'vitest';

const pathname = '/dcim/connections/power';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, ...props }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={to} {...props} />,
  useNavigate: () => vi.fn(),
  useLocation: ({ select }: { select?: (location: { pathname: string }) => unknown } = {}) =>
    select ? select({ pathname }) : { pathname },
}));

import { ListingTabs, activeListingTab } from '../listing-tabs';

const TABS = [
  { title: 'Cables', url: '/dcim/cables' },
  { title: 'Interface Connections', url: '/dcim/connections/interfaces' },
  { title: 'Power Connections', url: '/dcim/connections/power' },
];

describe('activeListingTab', () => {
  it('picks the tab whose page holds the pathname', () => {
    expect(activeListingTab('/dcim/connections/power', TABS)?.title).toBe('Power Connections');
    expect(activeListingTab('/dcim/cables', TABS)?.title).toBe('Cables');
  });

  it('returns nothing outside the group', () => {
    expect(activeListingTab('/dcim/racks', TABS)).toBeUndefined();
  });

  it('prefers the longest matching url', () => {
    const nested = [
      { title: 'Prefix Lists', url: '/bgp/prefix-lists' },
      { title: 'Rules', url: '/bgp/prefix-lists/rules' },
    ];
    expect(activeListingTab('/bgp/prefix-lists/rules', nested)?.title).toBe('Rules');
  });
});

describe('ListingTabs', () => {
  it('offers every tab page and selects the current one', () => {
    render(<ListingTabs tabs={TABS} />);
    const select = screen.getByRole('combobox');
    expect(select).toHaveValue('/dcim/connections/power');
    expect([...select.querySelectorAll('option')].map((option) => option.textContent)).toEqual(
      TABS.map((tab) => tab.title),
    );
  });
});
