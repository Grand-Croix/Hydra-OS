import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen } from '@testing-library/react';
import { Hash, Warehouse } from 'lucide-react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { createEntityFact, HeaderFact, HeaderFactCopy, HeaderFactExternal, HeaderFactLink } from '../header-fact';
import { HEADER_FACT_CORNERS } from '../page-header';

window.scrollTo = vi.fn();

async function renderInRouter(node: ReactNode) {
  const rootRoute = createRootRoute({ component: () => node });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(<RouterProvider router={router} />);
  return screen.findByRole('link');
}

describe('HeaderFact', () => {
  it('renders the label and the value', () => {
    render(
      <HeaderFact label="Serial" icon={Hash}>
        SN-123
      </HeaderFact>,
    );
    expect(screen.getByText('Serial')).toBeInTheDocument();
    expect(screen.getByText('SN-123')).toHaveAttribute('title', 'SN-123');
  });

  it.each([null, undefined, false, ''])('renders nothing for the empty value %j', (value) => {
    const { container } = render(
      <HeaderFact label="Serial" icon={Hash}>
        {value}
      </HeaderFact>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders a zero', () => {
    render(
      <HeaderFact label="Sessions" icon={Hash}>
        {0}
      </HeaderFact>,
    );
    expect(screen.getByText('0')).toBeInTheDocument();
  });

  it.each(HEADER_FACT_CORNERS)('rounds the corner HeaderFacts flags with %s', (corner) => {
    const { container } = render(
      <HeaderFact label="Serial" icon={Hash}>
        SN-123
      </HeaderFact>,
    );
    expect(container.firstElementChild?.classList).toContain(`${corner}:rounded-${corner.slice('data-'.length)}-lg`);
  });
});

describe('HeaderFactLink', () => {
  it('makes the whole box the link', async () => {
    const link = await renderInRouter(
      <HeaderFactLink to="/zones/$id" params={{ id: 'z1' }} label="Zone" icon={Warehouse}>
        us-east
      </HeaderFactLink>,
    );
    expect(link).toHaveAttribute('href', '/zones/z1');
    expect(link).toHaveTextContent('Zone');
    expect(link).toHaveTextContent('us-east');
  });
});

describe('createEntityFact', () => {
  const EntityFact = createEntityFact({
    zone: { icon: Warehouse, route: (id: string) => ({ to: '/zones/$id', params: { id } }) },
    cluster: { icon: Warehouse, route: null },
  });

  it('links a kind that has a detail page', async () => {
    const link = await renderInRouter(<EntityFact label="Zone" kind="zone" target={{ id: 'z1', name: 'us-east' }} />);
    expect(link).toHaveAttribute('href', '/zones/z1');
  });

  it('renders a static box for a kind without a page', () => {
    render(<EntityFact label="Cluster" kind="cluster" target={{ id: 'c1', name: 'c-01' }} />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('c-01')).toBeInTheDocument();
  });

  it('renders nothing without a target', () => {
    const { container } = render(<EntityFact label="Zone" kind="zone" target={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('HeaderFactCopy', () => {
  it('copies the value when the box is clicked', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<HeaderFactCopy label="BMC" icon={Hash} value="10.0.0.7" />);
    fireEvent.click(screen.getByRole('button', { name: /BMC/ }));
    expect(writeText).toHaveBeenCalledWith('10.0.0.7');
  });

  it('renders nothing for an empty value', () => {
    const { container } = render(<HeaderFactCopy label="BMC" icon={Hash} value={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('HeaderFactExternal', () => {
  it('opens the url in a new tab', () => {
    render(
      <HeaderFactExternal href="https://example.com/map" label="Map" icon={Hash}>
        1, 2
      </HeaderFactExternal>,
    );
    const link = screen.getByRole('link', { name: /Map/ });
    expect(link).toHaveAttribute('href', 'https://example.com/map');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('renders nothing for an empty value', () => {
    const { container } = render(<HeaderFactExternal href="https://example.com/map" label="Map" icon={Hash} />);
    expect(container).toBeEmptyDOMElement();
  });
});
