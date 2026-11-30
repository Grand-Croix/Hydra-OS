import { fireEvent, render, screen } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useMembersQuery, useRolesQuery, usePermissionCatalogQuery, caller } = vi.hoisted(() => ({
  useMembersQuery: vi.fn(),
  useRolesQuery: vi.fn(),
  usePermissionCatalogQuery: vi.fn(),
  caller: { id: '', email: '', permissions: new Set<string>() },
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getOrganizationMemberships: { useQuery: useMembersQuery },
    listOrganizationRoles: { useQuery: useRolesQuery },
    listPermissions: { useQuery: usePermissionCatalogQuery },
  },
}));

vi.mock('@repo/auth/client', () => ({
  useSession: () => ({ data: { user: { id: caller.id, email: caller.email } } }),
}));

vi.mock('~/hooks/use-permissions', () => ({ usePermissions: () => ({ permissions: caller.permissions }) }));

import type { SsoSettingsFormValues } from '../sso-settings-card';
import { SsoStrictModeFields } from '../sso-strict-mode-fields';

const roles = [
  { id: 'role-owner', name: 'Owner', isOwnerCapable: true },
  { id: 'role-co-owner', name: 'Co-owner', isOwnerCapable: true },
  { id: 'role-admin', name: 'Admin', isOwnerCapable: false },
];

const members = [
  { userId: 'user-owner', assignedRoleId: 'role-owner', user: { email: 'owner@example.com' } },
  { userId: 'user-co-owner', assignedRoleId: 'role-co-owner', user: { email: 'co-owner@example.com' } },
  { userId: 'user-admin', assignedRoleId: 'role-admin', user: { email: 'admin@example.com' } },
  { userId: 'user-managed', assignedRoleId: null, user: { email: 'managed@example.com' } },
  { userId: 'user-managed-2', assignedRoleId: null, user: { email: 'managed-2@example.com' } },
];

const permissionCatalog = [
  { resource: 'organization', action: 'configure-sso' },
  { resource: 'member', action: 'read' },
];
const EACH_CATALOG_PERMISSION = ['organization:configure-sso', 'member:read'];
const OWNER_ONLY_HINT = /Only an owner can change strict mode or the break-glass account\./;

function signInAs(id: string, email: string, permissions: string[]) {
  caller.id = id;
  caller.email = email;
  caller.permissions = new Set(permissions);
}

function breakGlassOptionLabels() {
  openSelect(screen.getByLabelText('Break-glass account'));
  return screen.getAllByRole('option').map((option) => option.textContent);
}

const formValues: SsoSettingsFormValues = {
  issuer: 'https://idp.example.com',
  domain: 'example.com',
  clientId: 'hydraos-sso',
  clientSecret: '',
  enabled: true,
  required: true,
  hasStoredSecret: true,
  rolesClaimName: 'roles',
  exactDomain: false,
  defaultRoleId: '',
  strict: false,
  breakGlassUserId: '',
  demoteOnMissingClaim: false,
};

function Harness({ domainVerified, ownerOnlyLocked = false }: { domainVerified: boolean; ownerOnlyLocked?: boolean }) {
  const form = useForm<SsoSettingsFormValues>({ defaultValues: formValues });
  return (
    <form>
      <SsoStrictModeFields
        control={form.control}
        setValue={form.setValue}
        organizationId="org-1"
        domainVerified={domainVerified}
        ownerOnlyLocked={ownerOnlyLocked}
      />
      <output data-testid="strict">{String(form.watch('strict'))}</output>
    </form>
  );
}

function openSelect(trigger: HTMLElement) {
  fireEvent.pointerDown(trigger, { button: 0, pointerId: 1 });
  fireEvent.pointerUp(trigger, { button: 0, pointerId: 1 });
  fireEvent.click(trigger);
}

describe('SsoStrictModeFields', () => {
  beforeEach(() => {
    useMembersQuery.mockReset();
    useRolesQuery.mockReset();
    usePermissionCatalogQuery.mockReset();
    useMembersQuery.mockReturnValue({ data: { status: 200, body: { data: members } }, isLoading: false });
    useRolesQuery.mockReturnValue({ data: { status: 200, body: roles }, isLoading: false });
    usePermissionCatalogQuery.mockReturnValue({ data: { status: 200, body: permissionCatalog }, isLoading: false });
    signInAs('user-admin', 'admin@example.com', ['organization:configure-sso']);
  });

  it('lists only the members whose role is owner-capable, by email', () => {
    render(<Harness domainVerified />);

    expect(breakGlassOptionLabels()).toEqual(['owner@example.com', 'co-owner@example.com']);
  });

  it('offers the signed-in user who holds each permission of the catalog and whose role is outside it', () => {
    signInAs('user-managed', 'managed@example.com', [...EACH_CATALOG_PERMISSION, 'staff:impersonate']);
    render(<Harness domainVerified />);

    expect(breakGlassOptionLabels()).toEqual([
      'owner@example.com',
      'co-owner@example.com',
      'managed@example.com (you)',
    ]);
  });

  it('offers a signed-in owner who is not on the first page of members', () => {
    signInAs('user-far', 'far@example.com', EACH_CATALOG_PERMISSION);
    render(<Harness domainVerified />);

    expect(breakGlassOptionLabels()).toEqual(['owner@example.com', 'co-owner@example.com', 'far@example.com (you)']);
  });

  it('does not offer a signed-in user who lacks a permission of the catalog', () => {
    signInAs('user-managed', 'managed@example.com', ['organization:configure-sso', 'staff:impersonate']);
    render(<Harness domainVerified />);

    expect(breakGlassOptionLabels()).toEqual(['owner@example.com', 'co-owner@example.com']);
  });

  it('does not offer the signed-in user while the permission catalog is not known', () => {
    signInAs('user-managed', 'managed@example.com', EACH_CATALOG_PERMISSION);
    usePermissionCatalogQuery.mockReturnValue({ data: undefined, isLoading: false });
    render(<Harness domainVerified />);

    expect(breakGlassOptionLabels()).toEqual(['owner@example.com', 'co-owner@example.com']);
  });

  it('lists a signed-in owner of the catalog once, with the mark', () => {
    signInAs('user-owner', 'owner@example.com', EACH_CATALOG_PERMISSION);
    render(<Harness domainVerified />);

    expect(breakGlassOptionLabels()).toEqual(['owner@example.com (you)', 'co-owner@example.com']);
  });

  it('does not offer another member whose role is outside the catalog', () => {
    signInAs('user-managed', 'managed@example.com', EACH_CATALOG_PERMISSION);
    render(<Harness domainVerified />);

    expect(breakGlassOptionLabels()).not.toContain('managed-2@example.com');
  });

  it('reads the first page of 100 members and shares the role and permission requests of the app', () => {
    render(<Harness domainVerified />);

    expect(useMembersQuery).toHaveBeenCalledWith(
      expect.objectContaining({ queryData: { query: { pageSize: 100 } } }),
    );
    expect(useRolesQuery).toHaveBeenCalledWith({ queryKey: ['organization-roles', 'org-1'] });
    expect(usePermissionCatalogQuery).toHaveBeenCalledWith({ queryKey: ['permissions'] });
  });

  it('disables the three controls while the domain is not verified', () => {
    render(<Harness domainVerified={false} />);

    expect(screen.getByRole('checkbox', { name: 'Strict mode' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByLabelText('Break-glass account')).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Demote when the role claim is missing' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('enables the three controls once the domain is verified', () => {
    render(<Harness domainVerified />);

    expect(screen.getByRole('checkbox', { name: 'Strict mode' })).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByLabelText('Break-glass account')).not.toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Demote when the role claim is missing' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('disables strict mode and the break-glass account when only an owner can change them, and says why', () => {
    render(<Harness domainVerified ownerOnlyLocked />);

    expect(screen.getByRole('checkbox', { name: 'Strict mode' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByLabelText('Break-glass account')).toBeDisabled();
    expect(screen.getByText(OWNER_ONLY_HINT)).toBeInTheDocument();
  });

  it('leaves demotion enabled when only an owner can change strict mode', () => {
    render(<Harness domainVerified ownerOnlyLocked />);

    expect(screen.getByRole('checkbox', { name: 'Demote when the role claim is missing' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('shows no owner line while the two owner controls are open', () => {
    render(<Harness domainVerified />);

    expect(screen.queryByText(OWNER_ONLY_HINT)).not.toBeInTheDocument();
  });

  it('asks for confirmation before strict mode turns on, and cancel leaves it off', () => {
    render(<Harness domainVerified />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Strict mode' }));

    expect(screen.getByText('Turn on strict mode?')).toBeInTheDocument();
    expect(screen.getByTestId('strict')).toHaveTextContent('false');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByText('Turn on strict mode?')).not.toBeInTheDocument();
    expect(screen.getByTestId('strict')).toHaveTextContent('false');
  });

  it('sets strict only after the confirmation', () => {
    render(<Harness domainVerified />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Strict mode' }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn on strict mode' }));

    expect(screen.getByTestId('strict')).toHaveTextContent('true');
    expect(screen.getByRole('checkbox', { name: 'Strict mode' })).toBeChecked();
  });
});
