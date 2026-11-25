import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, createServiceUser, actor } = vi.hoisted(() => ({
  navigate: vi.fn(),
  createServiceUser: vi.fn(),
  actor: { permissions: new Set<string>() },
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => options,
  useNavigate: () => navigate,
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

const OWNER_PERMISSIONS = ['service-user:read', 'service-user:manage', 'device:read', 'billing:read'];
const ADMIN_PERMISSIONS = ['service-user:read', 'service-user:manage', 'device:read'];

function role(id: string, name: string, permissionKeys: string[], isOwnerCapable: boolean) {
  return {
    id,
    name,
    slug: name.toLowerCase(),
    isSystem: true,
    isOwnerCapable,
    rolePermissions: permissionKeys.map((key) => {
      const [resource, action] = key.split(':');
      return { id: `${id}-${key}`, permission: { resource, action } };
    }),
    _count: { members: 1, invitations: 0 },
    createdAt: new Date('2026-10-01T00:00:00Z'),
    updatedAt: new Date('2026-10-01T00:00:00Z'),
  };
}

const roles = [
  role('role-owner', 'Owner', OWNER_PERMISSIONS, true),
  role('role-admin', 'Admin', ADMIN_PERMISSIONS, false),
  role('role-member', 'Member', ['device:read'], false),
  role('role-billing', 'Billing', ['billing:read'], false),
];

vi.mock('~/lib/api', () => ({
  tsr: {
    listOrganizationRoles: { useQuery: () => ({ data: { status: 200, body: roles }, isLoading: false }) },
    createServiceUser: { useMutation: () => ({ mutateAsync: createServiceUser, isPending: false }) },
  },
}));

import { CreateServiceUserPage } from './create';

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CreateServiceUserPage />
    </QueryClientProvider>,
  );
}

function openSelect(trigger: HTMLElement) {
  fireEvent.pointerDown(trigger, { button: 0, pointerId: 1 });
  fireEvent.pointerUp(trigger, { button: 0, pointerId: 1 });
  fireEvent.click(trigger);
}

function selectOption(label: string) {
  const option = screen.getAllByRole('option').find((node) => node.textContent === label);
  if (!option) throw new Error(`No option with text "${label}"`);
  fireEvent.pointerDown(option, { button: 0, pointerId: 1 });
  fireEvent.pointerUp(option, { button: 0, pointerId: 1 });
  fireEvent.click(option);
}

function roleOptionLabels() {
  openSelect(screen.getByLabelText('Role'));
  return screen.getAllByRole('option').map((option) => option.textContent);
}

describe('CreateServiceUserPage role options', () => {
  beforeEach(() => {
    navigate.mockReset();
    createServiceUser.mockReset().mockResolvedValue({ status: 201, body: {} });
  });

  it('offers an admin only the roles whose permissions the admin holds', () => {
    actor.permissions = new Set(ADMIN_PERMISSIONS);
    renderPage();

    expect(roleOptionLabels()).toEqual(['Admin', 'Member']);
  });

  it('offers an owner-capable actor every role, owner included', () => {
    actor.permissions = new Set(OWNER_PERMISSIONS);
    renderPage();

    expect(roleOptionLabels()).toEqual(['Owner', 'Admin', 'Member', 'Billing']);
  });

  it('offers nothing while the viewer holds no permissions', () => {
    actor.permissions = new Set();
    renderPage();

    expect(screen.getByLabelText('Role')).toHaveTextContent('No roles available');
    expect(screen.getByRole('button', { name: 'Create Service User' })).toBeDisabled();
  });

  it('creates the service user with the chosen name and role', async () => {
    actor.permissions = new Set(ADMIN_PERMISSIONS);
    renderPage();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  ci-pipeline  ' } });
    openSelect(screen.getByLabelText('Role'));
    selectOption('Member');
    fireEvent.click(screen.getByRole('button', { name: 'Create Service User' }));

    await waitFor(() => expect(createServiceUser).toHaveBeenCalled());
    expect(createServiceUser.mock.calls[0][0]).toEqual({ body: { name: 'ci-pipeline', roleId: 'role-member' } });
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/organizations/service-users' }));
  });
});
