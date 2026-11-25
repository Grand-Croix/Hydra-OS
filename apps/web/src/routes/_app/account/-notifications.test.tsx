import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { usePreferencesQuery, useUpdatePreferences } = vi.hoisted(() => ({
  usePreferencesQuery: vi.fn(),
  useUpdatePreferences: vi.fn(),
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getNotificationPreferences: { useQuery: usePreferencesQuery },
    updateNotificationPreferences: { useMutation: useUpdatePreferences },
  },
}));

import { NotificationSettingsPage } from './notifications';

const saved = { status: 200 as const, body: { inApp: true, email: true } };

function renderPage() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<NotificationSettingsPage />, { wrapper });
}

describe('NotificationSettingsPage', () => {
  const mutateAsync = vi.fn().mockResolvedValue({ status: 200, body: { inApp: true, email: false } });

  beforeEach(() => {
    mutateAsync.mockClear();
    usePreferencesQuery.mockReturnValue({ data: saved });
    useUpdatePreferences.mockReturnValue({ mutateAsync, isPending: false });
  });

  it('shows the saved channels and saves a change', async () => {
    renderPage();

    expect(screen.getByRole('checkbox', { name: 'In-app' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Email' })).toBeChecked();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Email' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledWith({ body: { inApp: true, email: false } });
    });
  });

  it('keeps the form disabled until preferences load', () => {
    usePreferencesQuery.mockReturnValue({ data: undefined });
    renderPage();

    expect(screen.getByRole('checkbox', { name: 'In-app' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('checkbox', { name: 'Email' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
  });

  it('says so when the preferences fail to load', () => {
    usePreferencesQuery.mockReturnValue({ data: undefined, isError: true });
    renderPage();

    expect(screen.getByText('Failed to load notification settings. Please try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
  });

  it('shows no load error while preferences are still loading', () => {
    usePreferencesQuery.mockReturnValue({ data: undefined, isError: false });
    renderPage();

    expect(screen.queryByText('Failed to load notification settings. Please try again.')).not.toBeInTheDocument();
  });

  it('keeps the last good preferences when a background refetch fails', () => {
    usePreferencesQuery.mockReturnValue({ data: { status: 200, body: { inApp: false, email: true } }, isError: true });
    renderPage();

    expect(screen.queryByText('Failed to load notification settings. Please try again.')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'In-app' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Email' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
  });

  it('warns when both channels are off', () => {
    renderPage();
    const hint = "You won't receive any notifications.";

    expect(screen.queryByText(hint)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'In-app' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Email' }));

    expect(screen.getByText(hint)).toBeInTheDocument();
  });
});
