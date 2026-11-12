// A detail page's tab strip shows on its tabs and hides on sub-pages (edit, dialogs) that are no tab.
import { cleanup, render, screen } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

let pathname = '';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, ...props }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={to} {...props} />,
  useNavigate: () => vi.fn(),
  useLocation: ({ select }: { select?: (location: { pathname: string }) => unknown } = {}) =>
    select ? select({ pathname }) : { pathname },
}));

import { DetailTabs } from '../detail-tabs';

const TABS = [
  { name: 'Overview', segment: '' },
  { name: 'Metadata', segment: 'metadata' },
];

describe('DetailTabs', () => {
  afterEach(cleanup);

  it('shows the strip on a tab', () => {
    pathname = '/users/u1/metadata';
    render(<DetailTabs basePath="/users/u1" tabs={TABS} />);
    expect(screen.getAllByText('Metadata').length).toBeGreaterThan(0);
  });

  it('hides the strip on a sub-page that is no tab', () => {
    pathname = '/users/u1/edit';
    const { container } = render(<DetailTabs basePath="/users/u1" tabs={TABS} />);
    expect(container).toBeEmptyDOMElement();
  });
});
