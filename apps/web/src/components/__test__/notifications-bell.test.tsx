import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useUnreadQuery, useListQuery, useMarkRead, useMarkAll } = vi.hoisted(() => ({
  useUnreadQuery: vi.fn(),
  useListQuery: vi.fn(),
  useMarkRead: vi.fn(),
  useMarkAll: vi.fn(),
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getNotificationUnreadCount: { useQuery: useUnreadQuery },
    listNotifications: { useQuery: useListQuery },
    markNotificationRead: { useMutation: useMarkRead },
    markAllNotificationsRead: { useMutation: useMarkAll },
  },
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...props }: { children: ReactNode; to: string }) => <a href={props.to}>{children}</a>,
}));

import { NotificationsBell } from '../notifications-bell';

const unreadNotification = {
  id: 'n1',
  title: 'Provisioning started',
  body: 'Provisioning of box has started.',
  href: '/deployments/dep-1',
  readAt: null,
  createdAt: '2026-11-25T12:00:00.000Z',
};

function renderBell() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<NotificationsBell organizationId="org-1" />, { wrapper });
}

describe('NotificationsBell', () => {
  const markAll = vi.fn();

  beforeEach(() => {
    markAll.mockClear();
    useUnreadQuery.mockReturnValue({ data: { status: 200, body: { count: 2 } } });
    useListQuery.mockReturnValue({ data: { status: 200, body: [unreadNotification] }, isPending: false });
    useMarkRead.mockReturnValue({ mutate: vi.fn(), isPending: false });
    useMarkAll.mockReturnValue({ mutate: markAll, isPending: false });
  });

  it('marks every unread notification read for the current organization', () => {
    renderBell();

    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 2 unread' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark all as read' }));

    expect(markAll).toHaveBeenCalledWith({ query: { organizationId: 'org-1' }, body: {} });
  });

  it('gives mark all as read its own failure toast', () => {
    renderBell();

    expect(useMarkAll).toHaveBeenCalledWith(
      expect.objectContaining({ meta: { errorMessage: 'Failed to mark notifications as read. Please try again.' } }),
    );
  });

  it('makes mark all as read a menu item, so arrow keys reach it, and disables it while pending', () => {
    useMarkAll.mockReturnValue({ mutate: markAll, isPending: true });
    renderBell();

    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 2 unread' }));

    expect(screen.queryByRole('button', { name: 'Mark all as read' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Mark all as read' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('ignores a click on mark all as read while the request is pending', () => {
    useMarkAll.mockReturnValue({ mutate: markAll, isPending: true });
    renderBell();

    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 2 unread' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark all as read' }));

    expect(markAll).not.toHaveBeenCalled();
  });

  it('hides the action when nothing is unread', () => {
    useUnreadQuery.mockReturnValue({ data: { status: 200, body: { count: 0 } } });
    useListQuery.mockReturnValue({
      data: { status: 200, body: [{ ...unreadNotification, readAt: '2026-11-25T12:05:00.000Z' }] },
      isPending: false,
    });
    renderBell();

    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));

    expect(screen.queryByRole('menuitem', { name: 'Mark all as read' })).not.toBeInTheDocument();
  });
});
