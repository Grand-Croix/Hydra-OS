import type { DeviceHealthSummary } from '@repo/api-client';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { diagnosticsKeys } from '../../hooks/use-diagnostics-api';
import { fakeDiagnosticsApi, renderWithDiagnostics } from '../../test/diagnostics-harness';
import { BmcHeaderFact, HealthHeaderFact, type DiagnosticDevice } from '../diagnostic-header-facts';

vi.mock('@tanstack/react-router', () => ({
  createLink:
    (Anchor: ComponentType<{ href: string }>) =>
    ({ to, ...props }: { to: string }) => <Anchor href={to} {...props} />,
}));

const DEVICE = '7f3a2c1e-9b0d-4e5f-a6c7-8d9e0f1a2b3c';

const device = (over: Partial<DiagnosticDevice> = {}): DiagnosticDevice => ({
  id: DEVICE,
  displayName: 'gpu-node-07',
  zoneId: null,
  zoneName: null,
  bmcIp: null,
  deployedOs: false,
  status: 'Inventory',
  ...over,
});

const summary: DeviceHealthSummary = {
  view: 'owner',
  source: 'snapshot',
  checkedAt: new Date(Date.now() - 4 * 60_000).toISOString(),
  checks: {
    primaryReachable: true,
    bmcIcmpReachable: true,
    bmcIpmiReachable: true,
    bmcRedfishReachable: true,
    bmcCredsValid: true,
    poweredOn: true,
    brokkrLiveRunning: null,
    pxeLinkClean: null,
    reachability: 'ok',
  },
  isHealthy: true,
  reason: null,
  icmpFiltered: false,
};

afterEach(cleanup);

describe('BmcHeaderFact', () => {
  it('renders the BMC address as a copyable box and never the device id', () => {
    render(<BmcHeaderFact device={device({ bmcIp: '10.40.0.17' })} />);
    expect(screen.getByRole('button', { name: /BMC/ })).toHaveTextContent('10.40.0.17');
    expect(screen.queryByText(DEVICE)).toBeNull();
  });

  it('renders nothing when no address is known', () => {
    const { container } = render(<BmcHeaderFact device={device()} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('HealthHeaderFact', () => {
  it('links the summary and the bmc reachability to the health page', async () => {
    const healthSummary = vi.fn().mockResolvedValue(summary);
    renderWithDiagnostics(<HealthHeaderFact device={device()} />, fakeDiagnosticsApi({ healthSummary }));

    const line = await screen.findByText(/^Last checked 4 min ago\. BMC ok\.$/);
    expect(line.closest('a')).toHaveAttribute('href', `/servers/${DEVICE}/health`);
    expect(line.closest('a')).toHaveTextContent('Health');
    expect(healthSummary).toHaveBeenCalledWith(DEVICE);
  });

  it('renders nothing when no health check is known', async () => {
    const none: DeviceHealthSummary = { ...summary, source: 'none', checkedAt: null };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = renderWithDiagnostics(
      <HealthHeaderFact device={device()} />,
      fakeDiagnosticsApi({ healthSummary: vi.fn().mockResolvedValue(none) }),
      queryClient,
    );
    await waitFor(() => expect(queryClient.getQueryState(diagnosticsKeys.health(DEVICE))?.status).toBe('success'));
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing until the summary has loaded', () => {
    const { container } = renderWithDiagnostics(
      <HealthHeaderFact device={device()} />,
      fakeDiagnosticsApi({ healthSummary: () => new Promise(() => {}) }),
    );
    expect(container).toBeEmptyDOMElement();
  });
});
