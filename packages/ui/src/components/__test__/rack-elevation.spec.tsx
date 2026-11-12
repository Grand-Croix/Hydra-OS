import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen } from '@testing-library/react';
import { Server, Zap } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import { RackElevation, type RackElevationProps } from '../rack-elevation';

window.scrollTo = vi.fn();

function renderElevation(props: Partial<RackElevationProps> = {}) {
  const onSelect = vi.fn();
  const rootRoute = createRootRoute({
    component: () => (
      <RackElevation
        startingUnit={1}
        heightU={4}
        devices={[
          {
            id: 'srv',
            label: 'gpu-01',
            icon: Server,
            tone: 'compute',
            link: { to: '/servers/$id', params: { id: 'srv' } },
            onSelect,
            face: 'FRONT',
            bottomUnit: 1,
            spanU: 2,
          },
        ]}
        zeroU={[{ id: 'pdu', label: 'pdu-a', icon: Zap, tone: 'power', link: null, face: 'REAR' }]}
        {...props}
      />
    ),
  });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(<RouterProvider router={router} />);
  return { onSelect, router };
}

describe('RackElevation', () => {
  it('draws both faces top-down with the device spanning its units', async () => {
    renderElevation();
    const link = await screen.findByRole('link', { name: /gpu-01/ });
    expect(link).toHaveAttribute('href', '/servers/srv');
    expect(link.style.gridRow).toBe('3 / span 2');
    expect(screen.getByText('Front', { selector: 'figcaption' })).toBeInTheDocument();
    expect(screen.getByText('Rear', { selector: 'figcaption' })).toBeInTheDocument();
  });

  it('opens the panel on a plain click and keeps the route', async () => {
    const { onSelect, router } = renderElevation();
    const link = await screen.findByRole('link', { name: /gpu-01/ });
    vi.useFakeTimers();
    fireEvent.click(link, { detail: 1 });
    vi.advanceTimersByTime(300);
    vi.useRealTimers();
    expect(onSelect).toHaveBeenCalledOnce();
    expect(router.state.location.pathname).toBe('/');
  });

  it('navigates on a double-click without opening the panel', async () => {
    const { onSelect, router } = renderElevation();
    const link = await screen.findByRole('link', { name: /gpu-01/ });
    fireEvent.click(link, { detail: 1 });
    fireEvent.click(link, { detail: 2 });
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/servers/srv'));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('outlines the highlighted device', async () => {
    renderElevation({ highlightDeviceId: 'srv' });
    expect(await screen.findByRole('link', { name: /gpu-01/ })).toHaveAttribute('aria-current', 'true');
  });

  it('lists 0U devices in the strip', async () => {
    renderElevation();
    const strip = await screen.findByRole('region', { name: '0U devices' });
    expect(strip).toHaveTextContent('pdu-a');
  });

  it('shows one face when the view selector picks it', async () => {
    renderElevation();
    fireEvent.click(await screen.findByRole('button', { name: 'Rear' }));
    expect(screen.queryByRole('link', { name: /gpu-01/ })).toBeNull();
    expect(screen.queryByText('Front', { selector: 'figcaption' })).toBeNull();
  });

  it('renders the dash when no device is 0U', async () => {
    renderElevation({ zeroU: [] });
    const strip = await screen.findByRole('region', { name: '0U devices' });
    expect(strip).toHaveTextContent('—');
  });
});
