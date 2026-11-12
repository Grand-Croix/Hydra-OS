import type { ZoneTelemetryDevice } from '@repo/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ZoneTelemetryDevicesCard, type ZoneTelemetryDevicesCardProps } from '../zone-telemetry-devices-card';

const PDU: ZoneTelemetryDevice = {
  id: 'p1',
  name: 'pdu-a',
  internalName: 'PDU-R1-A',
  role: 'PDU',
  monitoringPaused: false,
  state: 'ok',
  stateSince: null,
};

function renderCard(props: Partial<ZoneTelemetryDevicesCardProps> = {}) {
  const listDevices = vi.fn().mockResolvedValue({ devices: [PDU], counts: [], truncated: false });
  const setMonitoringPaused = vi.fn().mockResolvedValue(true);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ZoneTelemetryDevicesCard
        zoneId="zone-1"
        listDevices={listDevices}
        setMonitoringPaused={setMonitoringPaused}
        {...props}
      />
    </QueryClientProvider>,
  );
  return { listDevices, setMonitoringPaused };
}

describe('ZoneTelemetryDevicesCard', () => {
  it('renders each device name through the app, so each app links to its own device page', async () => {
    renderCard({ renderName: (device) => <a href={`/devices/${device.id}`}>{device.name}</a> });

    expect(await screen.findByRole('link', { name: 'pdu-a' })).toHaveAttribute('href', '/devices/p1');
  });

  it('pauses collection through the app and refetches the list', async () => {
    const { listDevices, setMonitoringPaused } = renderCard();

    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }));

    await waitFor(() => expect(setMonitoringPaused).toHaveBeenCalledWith('p1', true));
    await waitFor(() => expect(listDevices).toHaveBeenCalledTimes(2));
  });

  it('says the listing failed when the app could not load it', async () => {
    renderCard({ listDevices: vi.fn().mockResolvedValue(null) });

    expect(await screen.findByText('Failed to load devices.')).toBeInTheDocument();
  });

  it('shows -- rather than a state badge for a device whose state is not known yet', async () => {
    renderCard({
      listDevices: vi.fn().mockResolvedValue({ devices: [{ ...PDU, state: 'no_data' }], counts: [], truncated: false }),
    });

    expect(await screen.findByText('--')).toBeInTheDocument();
    expect(screen.queryByText('No data')).not.toBeInTheDocument();
  });
});
