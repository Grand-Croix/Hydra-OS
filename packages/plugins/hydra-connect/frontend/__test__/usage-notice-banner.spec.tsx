// Proves the usage notice shows to an operator while reporting is on, until any operator dismisses it for all.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const useStatusQuery = vi.fn();
const mutate = vi.fn();
let mutationOptions: { onSuccess?: () => unknown } = {};

vi.mock('../client', () => ({
  tsr: {
    hydraConnectGetStatus: { useQuery: (...args: unknown[]) => useStatusQuery(...args) },
    hydraConnectDismissUsageNotice: {
      useMutation: (options: { onSuccess?: () => unknown }) => {
        mutationOptions = options;
        return { mutate, isPending: false };
      },
    },
  },
  hydraConnectQueryKeys: {
    all: ['hydra-connect'],
    status: (organizationId: string) => ['hydra-connect', organizationId, 'status'],
  },
  PRIVACY_POLICY_URL: 'https://example.test/privacy',
  HYDRA_CONNECT_README_URL: 'https://example.test/readme',
}));

import { UsageNoticeBanner } from '../usage-notice-banner';

function stubStatus(status: number, body: { enabled?: boolean; usageNoticeDismissedAt?: Date | null } = {}) {
  useStatusQuery.mockReturnValue({
    data: { status, body: { enabled: true, usageNoticeDismissedAt: null, ...body } },
  });
}

const queryClient = new QueryClient();
const renderBanner = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <UsageNoticeBanner pathname="/dashboard" organizationId="org-a" />
    </QueryClientProvider>,
  );

describe('UsageNoticeBanner', () => {
  beforeEach(() => {
    useStatusQuery.mockReset();
    mutate.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows the notice and links the privacy policy and the readme while reporting is on', () => {
    stubStatus(200);

    renderBanner();

    expect(screen.getByText('Your install helps shape Hydra OS')).toBeTruthy();
    expect(screen.getByText('Privacy Policy').getAttribute('href')).toBe('https://example.test/privacy');
    expect(screen.getByText('Readme').getAttribute('href')).toBe('https://example.test/readme');
  });

  it('renders nothing when reporting is off', () => {
    stubStatus(200, { enabled: false });

    expect(renderBanner().container.firstChild).toBeNull();
  });

  it('renders nothing once an operator dismissed it', () => {
    stubStatus(200, { usageNoticeDismissedAt: new Date('2026-11-23T00:00:00Z') });

    expect(renderBanner().container.firstChild).toBeNull();
  });

  it('renders nothing when the viewer cannot read the status', () => {
    stubStatus(403);

    expect(renderBanner().container.firstChild).toBeNull();
  });

  it('dismisses for every operator and refetches every organization status', async () => {
    stubStatus(200);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    renderBanner();

    fireEvent.click(screen.getByText('Got it'));
    await mutationOptions.onSuccess?.();

    expect(mutate).toHaveBeenCalledWith({ body: {} });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hydra-connect'] });
  });
});
