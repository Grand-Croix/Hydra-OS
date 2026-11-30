import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  close = vi.fn();
  onmessage: ((event: MessageEvent) => void) | null = null;
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
}

const latestSource = (): FakeEventSource => {
  const source = FakeEventSource.instances.at(-1);
  if (!source) throw new Error('NotificationsBell opened no EventSource');
  return source;
};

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

const meta = (totalPages: number) => ({ page: 1, pageSize: 20, totalItems: totalPages * 20, totalPages });

function renderBell(client = new QueryClient()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<NotificationsBell organizationId="org-1" />, { wrapper });
}

const lastListQueryPage = (): number | undefined => useListQuery.mock.lastCall?.[0].queryData.query.page;

describe('NotificationsBell', () => {
  const markAll = vi.fn();

  beforeEach(() => {
    markAll.mockClear();
    useListQuery.mockClear();
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    useUnreadQuery.mockReturnValue({ data: { status: 200, body: { count: 2 } } });
    useListQuery.mockReturnValue({
      data: { status: 200, body: { data: [unreadNotification], meta: meta(1) } },
      isPending: false,
      isFetching: false,
    });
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
      data: {
        status: 200,
        body: { data: [{ ...unreadNotification, readAt: '2026-11-25T12:05:00.000Z' }], meta: meta(1) },
      },
      isPending: false,
      isFetching: false,
    });
    renderBell();

    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));

    expect(screen.queryByRole('menuitem', { name: 'Mark all as read' })).not.toBeInTheDocument();
  });

  it('offers another page while more pages remain', () => {
    useListQuery.mockReturnValue({
      data: { status: 200, body: { data: [unreadNotification], meta: meta(2) } },
      isPending: false,
      isFetching: false,
    });
    renderBell();

    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 2 unread' }));

    expect(screen.getByRole('menuitem', { name: 'Load more' })).toBeInTheDocument();
  });

  describe('inbox change stream', () => {
    beforeEach(() => {
      useListQuery.mockReturnValue({
        data: { status: 200, body: { data: [unreadNotification], meta: meta(2) } },
        isPending: false,
        isFetching: false,
      });
    });

    it('listens on the notification event stream', () => {
      renderBell();

      expect(FakeEventSource.instances).toHaveLength(1);
      expect(latestSource().url).toBe('/api/events/notifications');
    });

    it('refetches every notifications query when the server pings', () => {
      const client = new QueryClient();
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      renderBell(client);

      act(() => latestSource().onmessage?.(new MessageEvent('message', { data: '{"type":"notifications.changed"}' })));

      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['notifications'] });
    });

    it('drops loaded pages and goes back to the first page on a ping', () => {
      renderBell();
      expect(lastListQueryPage()).toBe(1);
      fireEvent.click(screen.getByRole('button', { name: 'Notifications, 2 unread' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Load more' }));
      expect(lastListQueryPage()).toBe(2);

      act(() => latestSource().onmessage?.(new MessageEvent('message', { data: '{"type":"notifications.changed"}' })));

      expect(lastListQueryPage()).toBe(1);
    });

    it('closes the stream on unmount', () => {
      const { unmount } = renderBell();
      const source = latestSource();

      unmount();

      expect(source.close).toHaveBeenCalledOnce();
    });
  });
});
