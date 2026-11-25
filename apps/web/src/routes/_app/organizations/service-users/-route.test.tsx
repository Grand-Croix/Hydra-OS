import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadRouteChunks } from '~/test/preload-route-chunks';

const { listServiceUsers, disableServiceUser, enableServiceUser, removeServiceUser, revokeKey, actor } = vi.hoisted(
  () => ({
    listServiceUsers: vi.fn(),
    disableServiceUser: vi.fn(),
    enableServiceUser: vi.fn(),
    removeServiceUser: vi.fn(),
    revokeKey: vi.fn(),
    actor: { permissions: new Set<string>() },
  }),
);

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  createFileRoute: () => (options: object) => ({ options }),
}));

vi.mock('@repo/auth/client', () => ({
  useSession: () => ({ data: { session: { activeOrganizationId: 'org-a' }, user: { id: 'actor' } } }),
}));

vi.mock('~/hooks/use-permissions', () => ({
  usePermissions: () => ({
    permissions: actor.permissions,
    can: (resource: string, action: string) => actor.permissions.has(`${resource}:${action}`),
    isLoading: false,
  }),
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    listServiceUsers: { useQuery: listServiceUsers },
    listPermissions: { useQuery: () => ({ data: { status: 200, body: [] }, isError: false, isFetching: false }) },
    listOrganizationRoles: {
      useQuery: () => ({ data: { status: 200, body: [] }, isError: false, isFetching: false }),
    },
    mintServiceUserApiKey: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
    disableServiceUser: { useMutation: () => ({ mutateAsync: disableServiceUser, isPending: false }) },
    enableServiceUser: { useMutation: () => ({ mutateAsync: enableServiceUser, isPending: false }) },
    removeServiceUser: { useMutation: () => ({ mutateAsync: removeServiceUser, isPending: false }) },
    revokeServiceUserApiKey: { useMutation: () => ({ mutateAsync: revokeKey, isPending: false }) },
    updateApiKey: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
  },
}));

import { Route } from './route';

window.scrollTo = vi.fn();
vi.stubGlobal(
  'matchMedia',
  vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
);

await preloadRouteChunks(Route);
const ServiceUsersPage = Route.options.component;
if (!ServiceUsersPage) throw new Error('service users route has no component');
const rootRoute = createRootRoute({ component: () => <ServiceUsersPage /> });

const serviceUsers = [
  {
    id: 'svc-active',
    name: 'ci-pipeline',
    role: 'Deployer',
    roleId: 'role-deployer',
    disabled: false,
    canEnable: false,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    apiKeys: [
      {
        id: 'key-1',
        name: 'deploy-key',
        start: 'brk_ab',
        expiresAt: new Date('2027-01-01T00:00:00Z'),
        createdAt: new Date('2026-11-02T00:00:00Z'),
        lastRequest: null,
        permissions: ['device:read', 'device:update'],
      },
    ],
  },
  {
    id: 'svc-disabled',
    name: 'old-bot',
    role: 'Member',
    roleId: 'role-member',
    disabled: true,
    canEnable: true,
    createdAt: new Date('2026-10-01T00:00:00Z'),
    apiKeys: [],
  },
  {
    id: 'svc-platform',
    name: 'platform-bot',
    role: 'Member',
    roleId: 'role-member',
    disabled: true,
    canEnable: false,
    createdAt: new Date('2026-09-01T00:00:00Z'),
    apiKeys: [],
  },
];

async function renderPage() {
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
  await router.load();
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

async function rowFor(name: string) {
  const row = (await screen.findByText(name)).closest('tr');
  if (!row) throw new Error(`no table row for ${name}`);
  return within(row);
}

describe('ServiceUsersPage', () => {
  beforeEach(() => {
    disableServiceUser.mockReset().mockResolvedValue({ status: 200, body: serviceUsers[0] });
    enableServiceUser.mockReset().mockResolvedValue({ status: 200, body: serviceUsers[0] });
    removeServiceUser.mockReset().mockResolvedValue({ status: 204, body: undefined });
    revokeKey.mockReset().mockResolvedValue({ status: 204, body: undefined });
    listServiceUsers.mockReturnValue({
      data: {
        status: 200,
        body: {
          data: serviceUsers,
          meta: { page: 1, pageSize: 20, totalItems: serviceUsers.length, totalPages: 1 },
        },
      },
      isPending: false,
      isFetching: false,
    });
  });

  it('lists each service user with its role, status and key count', async () => {
    actor.permissions = new Set(['service-user:read']);
    await renderPage();

    const active = await rowFor('ci-pipeline');
    expect(active.getByText('Deployer')).toBeInTheDocument();
    expect(active.getByText('Active')).toBeInTheDocument();
    expect(active.getByRole('button', { name: 'View API keys for ci-pipeline' })).toHaveTextContent('1 key');

    const disabled = await rowFor('old-bot');
    expect(disabled.getByText('Disabled')).toBeInTheDocument();
    expect(disabled.getByRole('button', { name: 'View API keys for old-bot' })).toHaveTextContent('0 keys');
  });

  it('hides every management action from a read-only viewer', async () => {
    actor.permissions = new Set(['service-user:read']);
    await renderPage();

    await rowFor('ci-pipeline');
    expect(screen.queryByRole('link', { name: /Create Service User/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actions for ci-pipeline' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View API keys for ci-pipeline' }));
    expect(await screen.findByText('deploy-key')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revoke deploy-key' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mint API Key' })).not.toBeInTheDocument();
  });

  it('offers create, mint, disable, remove and revoke to a viewer holding service-user:manage', async () => {
    actor.permissions = new Set(['service-user:read', 'service-user:manage']);
    await renderPage();

    await rowFor('ci-pipeline');
    expect(screen.getByRole('link', { name: /Create Service User/ })).toHaveAttribute(
      'href',
      '/organizations/service-users/create',
    );
    expect(screen.getByRole('button', { name: 'Actions for ci-pipeline' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions for old-bot' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View API keys for ci-pipeline' }));
    expect(await screen.findByRole('button', { name: 'Revoke deploy-key' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mint API Key' })).toBeInTheDocument();
  });

  it('disables a service user only after confirming', async () => {
    actor.permissions = new Set(['service-user:read', 'service-user:manage']);
    await renderPage();

    await rowFor('ci-pipeline');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for ci-pipeline' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable' }));
    expect(disableServiceUser).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: 'Disable' }));
    await waitFor(() =>
      expect(disableServiceUser).toHaveBeenCalledWith({ params: { serviceUserId: 'svc-active' }, body: {} }),
    );
  });

  it('offers Mint, Disable and Remove, but not Enable, for an active service user', async () => {
    actor.permissions = new Set(['service-user:read', 'service-user:manage']);
    await renderPage();

    await rowFor('ci-pipeline');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for ci-pipeline' }));
    expect(await screen.findByRole('menuitem', { name: 'Mint API Key' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Disable' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Enable' })).not.toBeInTheDocument();
  });

  it('offers Enable and Remove, but not Mint or Disable, for a service user the organization disabled', async () => {
    actor.permissions = new Set(['service-user:read', 'service-user:manage']);
    await renderPage();

    await rowFor('old-bot');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for old-bot' }));
    expect(await screen.findByRole('menuitem', { name: 'Enable' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Mint API Key' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Disable' })).not.toBeInTheDocument();
  });

  it('offers only Remove for a service user the organization cannot enable', async () => {
    actor.permissions = new Set(['service-user:read', 'service-user:manage']);
    await renderPage();

    await rowFor('platform-bot');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for platform-bot' }));
    expect(await screen.findByRole('menuitem', { name: 'Remove' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Enable' })).not.toBeInTheDocument();
  });

  it('enables a service user only after confirming', async () => {
    actor.permissions = new Set(['service-user:read', 'service-user:manage']);
    await renderPage();

    await rowFor('old-bot');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for old-bot' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Enable' }));
    expect(enableServiceUser).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: 'Enable' }));
    await waitFor(() =>
      expect(enableServiceUser).toHaveBeenCalledWith({ params: { serviceUserId: 'svc-disabled' }, body: {} }),
    );
  });

  it('removes a service user only after confirming', async () => {
    actor.permissions = new Set(['service-user:read', 'service-user:manage']);
    await renderPage();

    await rowFor('ci-pipeline');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for ci-pipeline' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    expect(removeServiceUser).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(removeServiceUser).toHaveBeenCalledWith({ params: { serviceUserId: 'svc-active' }, body: {} }),
    );
  });

  it('revokes a key only after confirming', async () => {
    actor.permissions = new Set(['service-user:read', 'service-user:manage']);
    await renderPage();

    await rowFor('ci-pipeline');
    fireEvent.click(screen.getByRole('button', { name: 'View API keys for ci-pipeline' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke deploy-key' }));
    expect(revokeKey).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
    await waitFor(() =>
      expect(revokeKey).toHaveBeenCalledWith({
        params: { serviceUserId: 'svc-active', apiKeyId: 'key-1' },
        body: {},
      }),
    );
  });

  it('shows a key’s permissions to a viewer who cannot manage service users', async () => {
    actor.permissions = new Set(['service-user:read']);
    await renderPage();

    await rowFor('ci-pipeline');
    fireEvent.click(screen.getByRole('button', { name: 'View API keys for ci-pipeline' }));
    expect(screen.queryByText('device:read')).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: 'View permissions of deploy-key' }));
    expect(screen.getByText('device:read')).toBeInTheDocument();
    expect(screen.getByText('device:update')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit permissions of deploy-key' })).not.toBeInTheDocument();
  });

  it('offers editing a key’s permissions to a viewer who can manage service users', async () => {
    actor.permissions = new Set(['service-user:read', 'service-user:manage']);
    await renderPage();

    await rowFor('ci-pipeline');
    fireEvent.click(screen.getByRole('button', { name: 'View API keys for ci-pipeline' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit permissions of deploy-key' }));

    expect(await screen.findByText('Edit permissions for deploy-key')).toBeInTheDocument();
  });

  it('shows a key that inherits its role without a permission list, and an empty scope as zero permissions', async () => {
    actor.permissions = new Set(['service-user:read']);
    const [active] = serviceUsers;
    const [key] = active.apiKeys;
    const withScopes = [
      {
        ...active,
        apiKeys: [
          { ...key, id: 'key-inherit', name: 'legacy-key', permissions: null },
          { ...key, id: 'key-empty', name: 'broken-key', permissions: [] },
        ],
      },
    ];
    listServiceUsers.mockReturnValue({
      data: {
        status: 200,
        body: { data: withScopes, meta: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 } },
      },
      isPending: false,
      isFetching: false,
    });
    await renderPage();

    await rowFor('ci-pipeline');
    fireEvent.click(screen.getByRole('button', { name: 'View API keys for ci-pipeline' }));

    expect(await screen.findByText("Inherits the role's live permissions")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View permissions of legacy-key' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View permissions of broken-key' }));
    expect(screen.getByRole('button', { name: 'Hide permissions of broken-key' })).toHaveTextContent('0 permissions');
  });
});
