import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, useGetApiKeyQuery, useListPermissionsQuery, useUpdateMutation } = vi.hoisted(() => ({
  navigate: vi.fn(),
  useGetApiKeyQuery: vi.fn(),
  useListPermissionsQuery: vi.fn(),
  useUpdateMutation: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: object) => ({ ...options, useParams: () => ({ apiKeyId: 'key-1' }) }),
  useNavigate: () => navigate,
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getApiKey: { useQuery: useGetApiKeyQuery },
    listPermissions: { useQuery: useListPermissionsQuery },
    updateApiKey: { useMutation: useUpdateMutation },
  },
}));

vi.mock('~/hooks/use-permissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('@repo/auth/client', () => ({ useSession: () => ({ data: { user: { id: 'u1' } } }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ApiKeyDetailsSheet } from './details.$apiKeyId';

function storedKey(permissions: string[] | null) {
  return {
    id: 'key-1',
    name: 'ci-key',
    start: 'brk_abc',
    prefix: 'brk_',
    userId: 'u1',
    organizationId: 'org-1',
    role: 'Member',
    enabled: true,
    expiresAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    requestCount: 0,
    remaining: null,
    lastRequest: null,
    metadata: null,
    permissions,
    createdByName: 'A',
    createdByEmail: 'a@example.com',
  };
}

function renderSheet(permissions: string[] | null) {
  useGetApiKeyQuery.mockReturnValue({ data: { status: 200, body: storedKey(permissions) }, isPending: false });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ApiKeyDetailsSheet />
    </QueryClientProvider>,
  );
}

describe('ApiKeyDetailsSheet permission scope', () => {
  const mutateAsync = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    mutateAsync.mockReset().mockResolvedValue({ status: 200, body: storedKey(['device:read']) });
    useUpdateMutation.mockReturnValue({ mutateAsync, isPending: false });
    useListPermissionsQuery.mockReturnValue({
      data: { status: 200, body: [{ resource: 'device', action: 'read' }] },
      isError: false,
      isFetching: false,
    });
  });

  it('refuses to save a restricted key whose last permission was cleared', async () => {
    renderSheet(['device:read']);

    fireEvent.click(await screen.findByRole('checkbox', { name: 'read' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Select at least one permission or untick Limit')).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('saves null when the limit is turned off entirely', async () => {
    renderSheet(['device:read']);

    fireEvent.click(await screen.findByRole('checkbox', { name: 'Limit to specific permissions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(mutateAsync.mock.calls[0][0].body).toEqual({ permissions: null });
  });

  it('saves the chosen permissions when the key is newly restricted', async () => {
    renderSheet(null);

    fireEvent.click(await screen.findByRole('checkbox', { name: 'Limit to specific permissions' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'read' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(mutateAsync.mock.calls[0][0].body).toEqual({ permissions: ['device:read'] });
  });
});
