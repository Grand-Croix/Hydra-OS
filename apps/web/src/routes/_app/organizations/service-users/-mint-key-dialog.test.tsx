import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ServiceUser } from '@repo/api-client';

const { mintKey } = vi.hoisted(() => ({ mintKey: vi.fn() }));

const ACTOR_PERMISSIONS = vi.hoisted(() => [
  'device:read',
  'device:update',
  'service-user:read',
  'service-user:manage',
  'billing:read',
]);
const ROLE_PERMISSIONS = ['device:read', 'service-user:read', 'service-user:manage', 'zone:read'];
const CATALOG = [
  'device:read',
  'device:update',
  'service-user:read',
  'service-user:manage',
  'billing:read',
  'zone:read',
];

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
      useQuery: () => ({ data: { status: 200, body: CATALOG.map(definition) }, isError: false, isFetching: false }),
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
    mintServiceUserApiKey: { useMutation: () => ({ mutateAsync: mintKey, isPending: false }) },
  },
}));

import { MintServiceUserApiKeyDialog } from './-mint-key-dialog';

window.scrollTo = vi.fn();

const SECRET = 'brk_once_only_secret_value';
const DAY = 24 * 60 * 60 * 1000;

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

function Harness() {
  const [target, setTarget] = useState<ServiceUser | null>(serviceUser);
  return (
    <>
      <button type="button" onClick={() => setTarget(serviceUser)}>
        Open mint dialog
      </button>
      {target && <MintServiceUserApiKeyDialog serviceUser={target} onClose={() => setTarget(null)} />}
    </>
  );
}

async function renderDialog() {
  const router = createRouter({
    routeTree: createRootRoute({ component: Harness }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await router.load();
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('MintServiceUserApiKeyDialog', () => {
  beforeEach(() => {
    mintKey.mockReset().mockResolvedValue({
      status: 201,
      body: {
        id: 'key-1',
        name: 'deploy',
        start: 'brk_on',
        expiresAt: new Date('2026-12-13T00:00:00Z'),
        createdAt: new Date('2026-11-13T00:00:00Z'),
        lastRequest: null,
        key: SECRET,
        permissions: ['device:read'],
      },
    });
  });

  it('offers only permissions the viewer holds, the role holds and an api key may carry', async () => {
    await renderDialog();

    expect(await screen.findByLabelText('device: read')).toBeInTheDocument();
    expect(screen.getByLabelText('service-user: read')).toBeInTheDocument();
    expect(screen.queryByLabelText('device: update')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('billing: read')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('zone: read')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('service-user: manage')).not.toBeInTheDocument();
  });

  it('refuses to mint a key with no permissions selected', async () => {
    await renderDialog();

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'deploy' } });
    fireEvent.change(screen.getByLabelText('Expiration (days)'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mint API Key' }));

    expect(await screen.findByText('Select at least one permission for the service user key')).toBeInTheDocument();
    expect(mintKey).not.toHaveBeenCalled();
  });

  it('shows the minted key once and drops it when the dialog closes', async () => {
    await renderDialog();

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'deploy' } });
    fireEvent.change(screen.getByLabelText('Expiration (days)'), { target: { value: '30' } });
    fireEvent.click(screen.getByLabelText('device: read'));
    fireEvent.click(screen.getByRole('button', { name: 'Mint API Key' }));

    expect(await screen.findByText(SECRET)).toBeInTheDocument();
    expect(mintKey.mock.calls[0][0]).toEqual({
      params: { serviceUserId: 'svc-1' },
      body: { name: 'deploy', expiresIn: 30 * DAY, permissions: ['device:read'] },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByText(SECRET)).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Open mint dialog' }));
    expect(await screen.findByRole('button', { name: 'Mint API Key' })).toBeInTheDocument();
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
  });
});
