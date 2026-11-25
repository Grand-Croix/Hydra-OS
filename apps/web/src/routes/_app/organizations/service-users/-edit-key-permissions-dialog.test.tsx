import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ServiceUser, ServiceUserApiKey } from '@repo/api-client';

const { updateKey, onClose, queryState } = vi.hoisted(() => ({
  updateKey: vi.fn(),
  onClose: vi.fn(),
  queryState: { loading: false, failed: false, fetching: false, pending: false },
}));

const ACTOR_PERMISSIONS = vi.hoisted(() => [
  'device:read',
  'device:update',
  'service-user:read',
  'service-user:manage',
]);
const ROLE_PERMISSIONS = ['device:read', 'service-user:read', 'service-user:manage', 'zone:read'];
const CATALOG = ['device:read', 'device:update', 'service-user:read', 'service-user:manage', 'zone:read'];

vi.mock('@repo/auth/client', () => ({
  useSession: () => ({ data: { session: { activeOrganizationId: 'org-a' }, user: { id: 'actor' } } }),
}));

vi.mock('~/hooks/use-permissions', () => {
  const permissions = new Set(ACTOR_PERMISSIONS);
  return {
    usePermissions: () => ({
      permissions,
      can: (resource: string, action: string) => permissions.has(`${resource}:${action}`),
      isLoading: false,
    }),
  };
});

function definition(key: string) {
  const [resource, action] = key.split(':');
  return { resource, action };
}

vi.mock('~/lib/api', () => ({
  tsr: {
    listPermissions: {
      useQuery: () => ({
        data: queryState.loading ? undefined : { status: 200, body: CATALOG.map(definition) },
        isError: queryState.failed,
        isFetching: queryState.fetching,
      }),
    },
    listOrganizationRoles: {
      useQuery: () => ({
        data: {
          status: 200,
          body: [
            {
              id: 'role-deployer',
              name: 'Deployer',
              slug: 'deployer',
              isSystem: false,
              isOwnerCapable: false,
              rolePermissions: ROLE_PERMISSIONS.map((key) => ({ id: key, permission: definition(key) })),
              _count: { members: 1, invitations: 0 },
              createdAt: new Date('2026-10-01T00:00:00Z'),
              updatedAt: new Date('2026-10-01T00:00:00Z'),
            },
          ],
        },
        isError: false,
        isFetching: false,
      }),
    },
    updateApiKey: { useMutation: () => ({ mutateAsync: updateKey, isPending: queryState.pending }) },
  },
}));

import { EditServiceUserKeyPermissionsDialog } from './-edit-key-permissions-dialog';

window.scrollTo = vi.fn();

const serviceUser: ServiceUser = {
  id: 'svc-1',
  name: 'ci-pipeline',
  role: 'Deployer',
  roleId: 'role-deployer',
  disabled: false,
  canEnable: false,
  createdAt: new Date('2026-11-01T00:00:00Z'),
  apiKeys: [],
};

function apiKey(permissions: string[] | null): ServiceUserApiKey {
  return {
    id: 'key-1',
    name: 'deploy-key',
    start: 'brk_ab',
    expiresAt: new Date('2027-01-01T00:00:00Z'),
    createdAt: new Date('2026-11-02T00:00:00Z'),
    lastRequest: null,
    permissions,
  };
}

const queryClient = new QueryClient();

async function renderDialog(key: ServiceUserApiKey) {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <EditServiceUserKeyPermissionsDialog serviceUser={serviceUser} apiKey={key} onClose={onClose} />,
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await router.load();
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('EditServiceUserKeyPermissionsDialog', () => {
  beforeEach(() => {
    updateKey.mockReset().mockResolvedValue({ status: 200, body: {} });
    onClose.mockReset();
    Object.assign(queryState, { loading: false, failed: false, fetching: false, pending: false });
  });

  it('starts from the key’s current permissions and offers only what the viewer and the role both hold', async () => {
    await renderDialog(apiKey(['device:read']));

    expect(await screen.findByLabelText('device: read')).toBeChecked();
    expect(screen.getByLabelText('service-user: read')).not.toBeChecked();
    expect(screen.queryByLabelText('device: update')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('zone: read')).not.toBeInTheDocument();
  });

  it('saves the new explicit scope on the key and closes', async () => {
    await renderDialog(apiKey(['device:read']));

    fireEvent.click(await screen.findByLabelText('service-user: read'));
    fireEvent.click(screen.getByRole('button', { name: 'Save permissions' }));

    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await waitFor(() => expect(updateKey).toHaveBeenCalledOnce());
    const [request] = updateKey.mock.calls[0];
    expect(request.params).toEqual({ apiKeyId: 'key-1' });
    expect([...request.body.permissions].sort()).toEqual(['device:read', 'service-user:read']);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['service-users'] });
  });

  it('refuses to save an empty scope', async () => {
    await renderDialog(apiKey(['device:read']));

    fireEvent.click(await screen.findByLabelText('device: read'));
    fireEvent.click(screen.getByRole('button', { name: 'Save permissions' }));

    expect(await screen.findByText('Select at least one permission for the service user key')).toBeInTheDocument();
    expect(updateKey).not.toHaveBeenCalled();
  });

  it('warns that permissions the viewer cannot keep are removed on save', async () => {
    await renderDialog(apiKey(['device:read', 'zone:read']));

    expect(await screen.findByText(/cannot keep 1 of this key's permissions \(zone:read\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save permissions' }));

    await waitFor(() => expect(updateKey).toHaveBeenCalledOnce());
    expect(updateKey.mock.calls[0][0].body.permissions).toEqual(['device:read']);
  });

  it('prefills a key that inherits the role with everything selectable', async () => {
    await renderDialog(apiKey(null));

    expect(await screen.findByText(/inherits Deployer's live permissions/)).toBeInTheDocument();
    expect(screen.getByLabelText('device: read')).toBeChecked();
    expect(screen.getByLabelText('service-user: read')).toBeChecked();
  });

  it('shows the server’s refusal and stays open', async () => {
    updateKey.mockRejectedValue(new Error('Cannot grant permissions you do not hold'));
    await renderDialog(apiKey(['device:read']));

    fireEvent.click(await screen.findByRole('button', { name: 'Save permissions' }));

    await waitFor(() =>
      expect(screen.getByText(/Cannot grant permissions you do not hold|Failed to update/)).toBeInTheDocument(),
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows no form while the permission catalog loads', async () => {
    queryState.loading = true;
    await renderDialog(apiKey(['device:read']));

    expect(await screen.findByText('Loading permissions…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save permissions' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('device: read')).not.toBeInTheDocument();
  });

  it('shows no form when the permission catalog fails to load', async () => {
    queryState.failed = true;
    await renderDialog(apiKey(['device:read']));

    expect(await screen.findByText(/Could not load the permission catalog/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save permissions' })).not.toBeInTheDocument();
  });

  it('keeps the form and the viewer’s selection through a background catalog refetch, but cannot save mid-refetch', async () => {
    const dialog = () => (
      <QueryClientProvider client={queryClient}>
        <EditServiceUserKeyPermissionsDialog
          serviceUser={serviceUser}
          apiKey={apiKey(['device:read'])}
          onClose={onClose}
        />
      </QueryClientProvider>
    );
    const { rerender } = render(dialog());
    fireEvent.click(await screen.findByLabelText('service-user: read'));

    queryState.fetching = true;
    rerender(dialog());

    expect(screen.getByLabelText('service-user: read')).toBeChecked();
    expect(screen.getByRole('button', { name: 'Save permissions' })).toBeDisabled();
  });

  it('stays open on Escape while a save is in flight', async () => {
    queryState.pending = true;
    await renderDialog(apiKey(['device:read']));

    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape when no save is in flight', async () => {
    await renderDialog(apiKey(['device:read']));

    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });

    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});
