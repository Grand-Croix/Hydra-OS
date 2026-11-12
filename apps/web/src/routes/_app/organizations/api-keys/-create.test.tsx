import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, useCreateMutation, useListPermissionsQuery } = vi.hoisted(() => ({
  navigate: vi.fn(),
  useCreateMutation: vi.fn(),
  useListPermissionsQuery: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => options,
  useNavigate: () => navigate,
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    createApiKey: { useMutation: useCreateMutation },
    listPermissions: { useQuery: useListPermissionsQuery },
  },
}));

vi.mock('~/hooks/use-permissions', () => ({ usePermissions: () => ({ can: () => true }) }));

import { CreateApiKeyPage } from './create';

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CreateApiKeyPage />
    </QueryClientProvider>,
  );
}

describe('CreateApiKeyPage permission scope', () => {
  const mutateAsync = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    mutateAsync.mockReset().mockResolvedValue({ status: 201, body: { key: 'brk_secret' } });
    useCreateMutation.mockReturnValue({ mutateAsync, isPending: false });
    useListPermissionsQuery.mockReturnValue({
      data: { status: 200, body: [{ resource: 'device', action: 'read' }] },
      isError: false,
      isFetching: false,
    });
  });

  it('refuses to create a restricted key with nothing selected', async () => {
    renderPage();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'zero-perm' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Limit this key to specific permissions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create Key' }));

    expect(await screen.findByText('Select at least one permission or untick Limit')).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('creates the key once a permission is selected', async () => {
    renderPage();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'scoped' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Limit this key to specific permissions' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'read' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create Key' }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(mutateAsync.mock.calls[0][0].body).toMatchObject({ name: 'scoped', permissions: ['device:read'] });
  });

  it('sends no scope at all when the key is left unrestricted', async () => {
    renderPage();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'inherit' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Key' }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(mutateAsync.mock.calls[0][0].body.permissions).toBeUndefined();
  });
});
