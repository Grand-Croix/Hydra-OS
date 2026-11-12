import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  useProviderQuery,
  useUpsertMutation,
  useDeleteMutation,
  useVerifyMutation,
  useRolesQuery,
  useMappingsQuery,
  useUpsertMappingMutation,
  useDeleteMappingMutation,
  useTestConnectionMutation,
  toast,
} = vi.hoisted(() => ({
  useProviderQuery: vi.fn(),
  useUpsertMutation: vi.fn(),
  useDeleteMutation: vi.fn(),
  useVerifyMutation: vi.fn(),
  useRolesQuery: vi.fn(),
  useMappingsQuery: vi.fn(),
  useUpsertMappingMutation: vi.fn(),
  useDeleteMappingMutation: vi.fn(),
  useTestConnectionMutation: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

vi.mock('sonner', () => ({ toast }));

vi.mock('~/lib/api', () => ({
  tsr: {
    getOrganizationSsoProvider: { useQuery: useProviderQuery },
    upsertOrganizationSsoProvider: { useMutation: useUpsertMutation },
    deleteOrganizationSsoProvider: { useMutation: useDeleteMutation },
    verifyOrganizationSsoDomain: { useMutation: useVerifyMutation },
    listOrganizationRoles: { useQuery: useRolesQuery },
    listSsoRoleMappings: { useQuery: useMappingsQuery },
    upsertSsoRoleMapping: { useMutation: useUpsertMappingMutation },
    deleteSsoRoleMapping: { useMutation: useDeleteMappingMutation },
    testOrganizationSsoConnection: { useMutation: useTestConnectionMutation },
  },
}));

import { SsoSettingsCard } from '../sso-settings-card';

const verification = {
  status: 'verified' as 'verified' | 'pending' | 'superseded',
  recordName: '_hydraos-sso.example.com',
  recordValue: 'hydraos-sso-verification=abc123',
  verifiedAt: new Date('2026-01-01') as Date | null,
};

const provider = {
  providerId: 'org-org-1',
  issuer: 'https://idp.example.com',
  domain: 'example.com',
  clientId: 'brokkr-sso',
  enabled: true,
  required: false,
  rolesClaimName: null as string | null,
  domainVerification: verification,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-02'),
};

const roles = [
  { id: 'role-member', name: 'Member', isOwnerCapable: false },
  { id: 'role-admin', name: 'Admin', isOwnerCapable: false },
  { id: 'role-owner', name: 'Owner', isOwnerCapable: true },
];

const mapping = {
  id: 'mapping-1',
  externalValue: 'Idp-Admin',
  internalRoleId: 'role-admin',
  internalRoleName: 'Admin',
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
};

// ts-rest's query throws every non-2xx response, so "no provider yet" arrives as an error, not as data.
type ProviderBody = Omit<typeof provider, 'enabled' | 'required'> & { enabled: boolean; required: boolean };

function mockQuery(body: ProviderBody | null) {
  const base = { isLoading: false, isPending: false, refetch: vi.fn() };
  if (body) return { ...base, data: { status: 200, body }, error: null, isError: false };
  return {
    ...base,
    data: undefined,
    error: { status: 404, body: { message: 'No SSO provider is configured for this organization' } },
    isError: true,
  };
}

function renderCard(props: { organizationId: string; canConfigure: boolean }, queryClient = new QueryClient()) {
  return render(
    <QueryClientProvider client={queryClient}>
      <SsoSettingsCard {...props} />
    </QueryClientProvider>,
  );
}

function fillEmptyForm() {
  fireEvent.change(screen.getByLabelText('Issuer URL'), { target: { value: 'https://idp.example.com' } });
  fireEvent.change(screen.getByLabelText('Email Domain'), { target: { value: 'example.com' } });
  fireEvent.change(screen.getByLabelText('Client ID'), { target: { value: 'brokkr-sso' } });
  fireEvent.change(screen.getByLabelText('Client Secret'), { target: { value: 'super-secret' } });
}

// The role picker is a Base UI Select, which opens its portaled popup on a pointerdown/pointerup
// pair rather than a plain click.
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

describe('SsoSettingsCard render', () => {
  beforeEach(() => {
    useProviderQuery.mockReset();
    useUpsertMutation.mockReset();
    useDeleteMutation.mockReset();
    useVerifyMutation.mockReset();
    useRolesQuery.mockReset();
    useMappingsQuery.mockReset();
    useUpsertMappingMutation.mockReset();
    useDeleteMappingMutation.mockReset();
    toast.success.mockReset();
    toast.error.mockReset();
    toast.warning.mockReset();

    useProviderQuery.mockReturnValue(mockQuery(null));
    useUpsertMutation.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    useDeleteMutation.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    useVerifyMutation.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    useRolesQuery.mockReturnValue({ data: { status: 200, body: roles }, isLoading: false, isError: false });
    useMappingsQuery.mockReturnValue({ data: { status: 200, body: [] }, isLoading: false, isError: false });
    useUpsertMappingMutation.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    useDeleteMappingMutation.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    useTestConnectionMutation.mockReset();
    useTestConnectionMutation.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
  });

  it('renders nothing without the configure-sso permission', () => {
    const { container } = renderCard({ organizationId: 'org-1', canConfigure: false });
    expect(container.firstChild).toBeNull();
  });

  it('shows the empty first-time form, not an error, when the API answers 404', () => {
    renderCard({ organizationId: 'org-1', canConfigure: true });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Issuer URL')).toHaveValue('');
    expect(screen.getByRole('button', { name: /save sso settings/i })).toBeInTheDocument();
  });

  it('shows the shared callback url in the empty state', () => {
    renderCard({ organizationId: 'org-1', canConfigure: true });
    expect(screen.getByText(`${window.location.origin}/api/v1/auth/sso/callback`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /remove sso provider/i })).not.toBeInTheDocument();
  });

  it('always calls out the Entra tenant-specific issuer and Optional Claim requirements', () => {
    renderCard({ organizationId: 'org-1', canConfigure: true });
    expect(screen.getByText(/tenant-specific issuer/i)).toBeInTheDocument();
    expect(screen.getByText(/Optional Claim/i)).toBeInTheDocument();
  });

  it('populates the form from the provider and leaves the secret blank', async () => {
    useProviderQuery.mockReturnValue(mockQuery(provider));
    renderCard({ organizationId: 'org-1', canConfigure: true });

    expect(await screen.findByDisplayValue('https://idp.example.com')).toBeInTheDocument();
    expect(screen.getByDisplayValue('example.com')).toBeInTheDocument();
    expect(screen.getByDisplayValue('brokkr-sso')).toBeInTheDocument();
    expect(screen.getByLabelText('Client Secret')).toHaveValue('');
    expect(screen.getByRole('button', { name: /remove sso provider/i })).toBeInTheDocument();
    expect(screen.getByText(`${window.location.origin}/api/v1/auth/sso/callback`)).toBeInTheDocument();
  });

  it('shows an error state with retry instead of the empty form when the provider fetch fails', () => {
    const refetch = vi.fn();
    useProviderQuery.mockReturnValue({
      data: undefined,
      error: { status: 500, body: { message: 'boom' } },
      isLoading: false,
      isPending: false,
      isError: true,
      refetch,
    });
    renderCard({ organizationId: 'org-1', canConfigure: true });

    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load the SSO configuration.');
    expect(screen.queryByLabelText('Issuer URL')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save sso settings/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalled();
  });

  it('asks for confirmation before enabling required mode and cancel leaves it off', async () => {
    useProviderQuery.mockReturnValue(mockQuery({ ...provider, required: false }));
    renderCard({ organizationId: 'org-1', canConfigure: true });
    await screen.findByDisplayValue('example.com');

    const [, requiredCheckbox] = screen.getAllByRole('checkbox');
    fireEvent.click(requiredCheckbox);

    expect(await screen.findByText('Require SSO sign-in?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByText('Require SSO sign-in?')).not.toBeInTheDocument());
    expect(requiredCheckbox).toHaveAttribute('aria-checked', 'false');
  });

  it('sets required only after the confirmation is accepted', async () => {
    useProviderQuery.mockReturnValue(mockQuery({ ...provider, required: false }));
    renderCard({ organizationId: 'org-1', canConfigure: true });
    await screen.findByDisplayValue('example.com');

    const [, requiredCheckbox] = screen.getAllByRole('checkbox');
    fireEvent.click(requiredCheckbox);

    expect(await screen.findByText('Require SSO sign-in?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Require SSO' }));

    await waitFor(() => expect(requiredCheckbox).toHaveAttribute('aria-checked', 'true'));
  });

  it('saves the entered configuration and invalidates the provider query on success', async () => {
    const upsertMutateAsync = vi.fn().mockResolvedValue({ status: 200, body: provider });
    useUpsertMutation.mockReturnValue({ mutateAsync: upsertMutateAsync, isPending: false });
    const queryClient = new QueryClient();
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    renderCard({ organizationId: 'org-1', canConfigure: true }, queryClient);

    fillEmptyForm();
    fireEvent.click(screen.getByRole('button', { name: /save sso settings/i }));

    await waitFor(() =>
      expect(upsertMutateAsync).toHaveBeenCalledWith({
        body: {
          issuer: 'https://idp.example.com',
          domain: 'example.com',
          clientId: 'brokkr-sso',
          clientSecret: 'super-secret',
          enabled: false,
          required: false,
          rolesClaimName: null,
        },
      }),
    );
    await waitFor(() => expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['organization-sso-provider'] }));
    expect(await screen.findByText('SSO settings saved!')).toBeInTheDocument();
  });

  it('omits clientSecret from the upsert body when left blank with a stored secret', async () => {
    useProviderQuery.mockReturnValue(mockQuery(provider));
    const upsertMutateAsync = vi.fn().mockResolvedValue({ status: 200, body: provider });
    useUpsertMutation.mockReturnValue({ mutateAsync: upsertMutateAsync, isPending: false });
    renderCard({ organizationId: 'org-1', canConfigure: true });

    await screen.findByDisplayValue('https://idp.example.com');
    fireEvent.click(screen.getByRole('button', { name: /save sso settings/i }));

    await waitFor(() =>
      expect(upsertMutateAsync).toHaveBeenCalledWith({
        body: {
          issuer: 'https://idp.example.com',
          domain: 'example.com',
          clientId: 'brokkr-sso',
          enabled: true,
          required: false,
          rolesClaimName: null,
        },
      }),
    );
    const [firstCall] = upsertMutateAsync.mock.calls;
    expect(firstCall?.[0].body).not.toHaveProperty('clientSecret');
  });

  it('renders the api message inline when the save fails with 400', async () => {
    const upsertMutateAsync = vi.fn().mockResolvedValue({
      status: 400,
      body: { message: 'Consumer email domains cannot be used for organization SSO' },
    });
    useUpsertMutation.mockReturnValue({ mutateAsync: upsertMutateAsync, isPending: false });
    renderCard({ organizationId: 'org-1', canConfigure: true });

    fillEmptyForm();
    fireEvent.click(screen.getByRole('button', { name: /save sso settings/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Consumer email domains cannot be used for organization SSO',
    );
    expect(screen.queryByText('SSO settings saved!')).not.toBeInTheDocument();
  });

  it('renders a conflict message inline when the save fails with 409', async () => {
    const upsertMutateAsync = vi.fn().mockResolvedValue({
      status: 409,
      body: { message: 'An SSO provider is already configured for this organization' },
    });
    useUpsertMutation.mockReturnValue({ mutateAsync: upsertMutateAsync, isPending: false });
    const queryClient = new QueryClient();
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    renderCard({ organizationId: 'org-1', canConfigure: true }, queryClient);

    fillEmptyForm();
    fireEvent.click(screen.getByRole('button', { name: /save sso settings/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An SSO provider is already configured for this organization',
    );
    expect(invalidateQueries).not.toHaveBeenCalled();
  });

  it('deletes the provider after the alert dialog confirmation and shows the empty state', async () => {
    let deleted = false;
    const base = { isLoading: false, isPending: false, refetch: vi.fn() };
    useProviderQuery.mockImplementation(() =>
      deleted
        ? {
            ...base,
            // react-query v5 retains the last successful `data` across a refetch that 404s —
            // the invalidated query's 404 must still win over this stale, retained provider.
            data: { status: 200, body: provider },
            error: { status: 404, body: { message: 'No SSO provider is configured for this organization' } },
            isError: true,
          }
        : mockQuery(provider),
    );
    const deleteMutateAsync = vi.fn().mockImplementation(() => {
      deleted = true;
      return Promise.resolve({ status: 200, body: {} });
    });
    useDeleteMutation.mockReturnValue({ mutateAsync: deleteMutateAsync, isPending: false });
    const queryClient = new QueryClient();
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    renderCard({ organizationId: 'org-1', canConfigure: true }, queryClient);

    await screen.findByDisplayValue('https://idp.example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Remove SSO provider' }));

    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove SSO provider' }));

    await waitFor(() => expect(deleteMutateAsync).toHaveBeenCalledWith({ body: {} }));
    await waitFor(() => expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['organization-sso-provider'] }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /remove sso provider/i })).not.toBeInTheDocument());
    expect(screen.getByLabelText('Issuer URL')).toHaveValue('');
  });

  describe('domain verification', () => {
    const pendingProvider = (overrides: Partial<typeof verification> = {}): ProviderBody => ({
      ...provider,
      enabled: false,
      domainVerification: { ...verification, status: 'pending', verifiedAt: null, ...overrides },
    });

    it('shows the record to publish, a Verify button and disabled Enable and Require while pending', async () => {
      useProviderQuery.mockReturnValue(mockQuery(pendingProvider()));
      renderCard({ organizationId: 'org-1', canConfigure: true });

      expect(await screen.findByText('Pending verification')).toBeInTheDocument();
      expect(screen.getByText('_hydraos-sso.example.com')).toBeInTheDocument();
      expect(screen.getByText('hydraos-sso-verification=abc123')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Copy record name' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Copy record value' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Verify domain' })).toBeEnabled();
      const [enabledBox, requiredBox] = screen.getAllByRole('checkbox');
      expect(enabledBox).toHaveAttribute('aria-disabled', 'true');
      expect(requiredBox).toHaveAttribute('aria-disabled', 'true');
    });

    it('enables the checkboxes and hides the record once verified', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      renderCard({ organizationId: 'org-1', canConfigure: true });

      expect(await screen.findByText('Verified')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Verify domain' })).not.toBeInTheDocument();
      const [enabledBox, requiredBox] = screen.getAllByRole('checkbox');
      expect(enabledBox).not.toHaveAttribute('aria-disabled', 'true');
      expect(requiredBox).not.toHaveAttribute('aria-disabled', 'true');
    });

    it('disables the checkboxes and explains the reset when the domain is edited', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      renderCard({ organizationId: 'org-1', canConfigure: true });
      await screen.findByDisplayValue('example.com');

      fireEvent.change(screen.getByLabelText('Email Domain'), { target: { value: 'other.example.com' } });

      expect(await screen.findByText(/Changing the domain resets verification/)).toBeInTheDocument();
      expect(screen.getAllByRole('checkbox')[0]).toHaveAttribute('aria-disabled', 'true');
    });

    it('saves with SSO off when the domain was edited', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      const upsertMutateAsync = vi.fn().mockResolvedValue({ status: 200, body: provider });
      useUpsertMutation.mockReturnValue({ mutateAsync: upsertMutateAsync, isPending: false });
      renderCard({ organizationId: 'org-1', canConfigure: true });
      await screen.findByDisplayValue('example.com');

      fireEvent.change(screen.getByLabelText('Email Domain'), { target: { value: 'other.example.com' } });
      fireEvent.click(screen.getByRole('button', { name: /save sso settings/i }));

      await waitFor(() =>
        expect(upsertMutateAsync).toHaveBeenCalledWith({
          body: expect.objectContaining({ domain: 'other.example.com', enabled: false, required: false }),
        }),
      );
    });

    it('verifies, toasts success and refreshes the provider', async () => {
      useProviderQuery.mockReturnValue(mockQuery(pendingProvider()));
      const verify = vi.fn().mockResolvedValue({
        status: 200,
        body: { status: 'verified', recordName: 'n', recordValue: 'v', reason: null, verifiedAt: new Date() },
      });
      useVerifyMutation.mockReturnValue({ mutateAsync: verify, isPending: false });
      const queryClient = new QueryClient();
      const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
      renderCard({ organizationId: 'org-1', canConfigure: true }, queryClient);

      fireEvent.click(await screen.findByRole('button', { name: 'Verify domain' }));

      await waitFor(() => expect(verify).toHaveBeenCalledWith({ body: {} }));
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['organization-sso-provider'] });
    });

    it('shows the pending reason inline when the record is not published yet', async () => {
      useProviderQuery.mockReturnValue(mockQuery(pendingProvider()));
      const verify = vi.fn().mockResolvedValue({
        status: 200,
        body: {
          status: 'pending',
          recordName: 'n',
          recordValue: 'v',
          reason: 'No TXT record was found at _hydraos-sso.example.com.',
          verifiedAt: null,
        },
      });
      useVerifyMutation.mockReturnValue({ mutateAsync: verify, isPending: false });
      renderCard({ organizationId: 'org-1', canConfigure: true });

      fireEvent.click(await screen.findByRole('button', { name: 'Verify domain' }));

      expect(await screen.findByRole('status')).toHaveTextContent('No TXT record was found');
      expect(toast.warning).toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
    });

    it('shows the api message when verification is rate limited', async () => {
      useProviderQuery.mockReturnValue(mockQuery(pendingProvider()));
      const verify = vi.fn().mockResolvedValue({ status: 429, body: { message: 'Too many attempts. Slow down.' } });
      useVerifyMutation.mockReturnValue({ mutateAsync: verify, isPending: false });
      renderCard({ organizationId: 'org-1', canConfigure: true });

      fireEvent.click(await screen.findByRole('button', { name: 'Verify domain' }));

      expect(await screen.findByRole('status')).toHaveTextContent('Too many attempts. Slow down.');
      expect(toast.error).toHaveBeenCalledWith('Too many attempts. Slow down.');
    });

    it('locks the Verify button while a verification is in flight', async () => {
      useProviderQuery.mockReturnValue(mockQuery(pendingProvider()));
      useVerifyMutation.mockReturnValue({ mutateAsync: vi.fn(), isPending: true });
      renderCard({ organizationId: 'org-1', canConfigure: true });

      expect(await screen.findByRole('button', { name: 'Verifying...' })).toBeDisabled();
    });

    it('explains a superseded claim', async () => {
      useProviderQuery.mockReturnValue(mockQuery(pendingProvider({ status: 'superseded' })));
      renderCard({ organizationId: 'org-1', canConfigure: true });

      expect(await screen.findByText('Claimed by another organization')).toBeInTheDocument();
      expect(screen.getByText(/Another organization verified this domain/)).toBeInTheDocument();
    });

    it('tells a first-time user the record appears after saving', () => {
      renderCard({ organizationId: 'org-1', canConfigure: true });
      expect(screen.getByText(/Save these settings to get the DNS record/)).toBeInTheDocument();
      expect(screen.getAllByRole('checkbox')[0]).toHaveAttribute('aria-disabled', 'true');
    });
  });

  describe('SSO role mapping', () => {
    it('does not render the role-sync section before a provider has been saved', () => {
      renderCard({ organizationId: 'org-1', canConfigure: true });
      expect(screen.queryByTestId('sso-role-mappings')).not.toBeInTheDocument();
    });

    it('lists existing role mappings once a provider is configured', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      useMappingsQuery.mockReturnValue({ data: { status: 200, body: [mapping] }, isLoading: false, isError: false });
      renderCard({ organizationId: 'org-1', canConfigure: true });

      const section = await screen.findByTestId('sso-role-mappings');
      expect(within(section).getByText('Idp-Admin')).toBeInTheDocument();
      expect(within(section).getByText('Admin')).toBeInTheDocument();
    });

    it('shows an error message when mappings fail to load', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      useMappingsQuery.mockReturnValue({ data: undefined, isLoading: false, isError: true });
      renderCard({ organizationId: 'org-1', canConfigure: true });

      const section = await screen.findByTestId('sso-role-mappings');
      expect(within(section).getByText('Failed to load role mappings.')).toBeInTheDocument();
    });

    it('says there are no mappings yet when the list is empty', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      renderCard({ organizationId: 'org-1', canConfigure: true });

      const section = await screen.findByTestId('sso-role-mappings');
      expect(within(section).getByText('No role mappings yet.')).toBeInTheDocument();
    });

    it('deletes a mapping and invalidates the mappings query', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      useMappingsQuery.mockReturnValue({ data: { status: 200, body: [mapping] }, isLoading: false, isError: false });
      const deleteMutateAsync = vi.fn().mockResolvedValue({ status: 200, body: { success: true } });
      useDeleteMappingMutation.mockReturnValue({ mutateAsync: deleteMutateAsync, isPending: false });
      const queryClient = new QueryClient();
      const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
      renderCard({ organizationId: 'org-1', canConfigure: true }, queryClient);

      const section = await screen.findByTestId('sso-role-mappings');
      fireEvent.click(within(section).getByRole('button', { name: 'Delete mapping for Idp-Admin' }));

      await waitFor(() => expect(deleteMutateAsync).toHaveBeenCalledWith({ params: { mappingId: 'mapping-1' }, body: {} }));
      await waitFor(() =>
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['sso-role-mappings', 'org-1'] }),
      );
    });

    it('opens an add-mapping form that rejects submission until a role is picked', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      const upsertMutateAsync = vi.fn();
      useUpsertMappingMutation.mockReturnValue({ mutateAsync: upsertMutateAsync, isPending: false });
      renderCard({ organizationId: 'org-1', canConfigure: true });

      const section = await screen.findByTestId('sso-role-mappings');
      fireEvent.click(within(section).getByRole('button', { name: /add mapping/i }));

      fireEvent.change(within(section).getByLabelText('External role-claim value'), {
        target: { value: 'Idp-Member' },
      });
      fireEvent.click(within(section).getByRole('button', { name: 'Add mapping' }));

      expect(await within(section).findByText('Select a role')).toBeInTheDocument();
      expect(upsertMutateAsync).not.toHaveBeenCalled();
    });

    it('offers every role in the mapping role picker, owner included', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      renderCard({ organizationId: 'org-1', canConfigure: true });

      const section = await screen.findByTestId('sso-role-mappings');
      fireEvent.click(within(section).getByRole('button', { name: /add mapping/i }));
      openSelect(within(section).getByLabelText('Internal role'));

      const optionLabels = screen.getAllByRole('option').map((option) => option.textContent);
      expect(optionLabels).toEqual(expect.arrayContaining(['Member', 'Admin', 'Owner']));
    });

    it('edits a mapping by updating its role, keeping the external value fixed as the upsert key', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      useMappingsQuery.mockReturnValue({ data: { status: 200, body: [mapping] }, isLoading: false, isError: false });
      const upsertMutateAsync = vi.fn().mockResolvedValue({ status: 200, body: mapping });
      useUpsertMappingMutation.mockReturnValue({ mutateAsync: upsertMutateAsync, isPending: false });
      renderCard({ organizationId: 'org-1', canConfigure: true });

      const section = await screen.findByTestId('sso-role-mappings');
      fireEvent.click(within(section).getByRole('button', { name: 'Edit mapping for Idp-Admin' }));

      const externalValueInput = within(section).getByLabelText('External role-claim value');
      expect(externalValueInput).toHaveValue('Idp-Admin');
      // The external value is the upsert key (providerId + externalValue); editing it would create
      // a second mapping instead of updating this row, so it is locked while editing.
      expect(externalValueInput).toBeDisabled();

      openSelect(within(section).getByLabelText('Internal role'));
      selectOption('Member');
      fireEvent.click(within(section).getByRole('button', { name: 'Save mapping' }));

      await waitFor(() =>
        expect(upsertMutateAsync).toHaveBeenCalledWith({
          body: { externalValue: 'Idp-Admin', internalRoleId: 'role-member' },
        }),
      );
    });

    it('leaves the external value editable when adding a new mapping', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      renderCard({ organizationId: 'org-1', canConfigure: true });

      const section = await screen.findByTestId('sso-role-mappings');
      fireEvent.click(within(section).getByRole('button', { name: /add mapping/i }));

      expect(within(section).getByLabelText('External role-claim value')).toBeEnabled();
    });
  });

  describe('SSO connection test', () => {
    it('does not render the connection-test section before a provider has been saved', () => {
      renderCard({ organizationId: 'org-1', canConfigure: true });
      expect(screen.queryByTestId('sso-connection-test')).not.toBeInTheDocument();
    });

    it('is available once a provider is configured, independent of domain verification', async () => {
      useProviderQuery.mockReturnValue(
        mockQuery({ ...provider, enabled: false, domainVerification: { ...verification, status: 'pending' } }),
      );
      renderCard({ organizationId: 'org-1', canConfigure: true });

      const section = await screen.findByTestId('sso-connection-test');
      expect(within(section).getByRole('button', { name: 'Test SSO Connection' })).toBeEnabled();
    });

    it('runs the test and shows discovery reachable plus a verified role mapping with its timestamp and role name', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      const test = vi.fn().mockResolvedValue({
        status: 200,
        body: {
          discovery: { ok: true, error: null },
          roleMapping: {
            claimNameConfigured: true,
            mappingCount: 2,
            hasOwnerCapableMapping: false,
            status: 'configured-and-verified',
            lastVerifiedAt: new Date('2026-01-05T12:00:00Z'),
            lastResolvedRoleName: 'Admin',
          },
          overallStatus: 'ok',
        },
      });
      useTestConnectionMutation.mockReturnValue({ mutateAsync: test, isPending: false });
      renderCard({ organizationId: 'org-1', canConfigure: true });

      const section = await screen.findByTestId('sso-connection-test');
      fireEvent.click(within(section).getByRole('button', { name: 'Test SSO Connection' }));

      await waitFor(() => expect(test).toHaveBeenCalledWith({ body: {} }));
      expect(await within(section).findByText('Reachable')).toBeInTheDocument();
      expect(within(section).getByText('Verified')).toBeInTheDocument();
      expect(within(section).getByText(/Last resolved to Admin on/)).toBeInTheDocument();
    });

    it('shows discovery unreachable with the error reason and a not-configured role mapping', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      const test = vi.fn().mockResolvedValue({
        status: 200,
        body: {
          discovery: { ok: false, error: 'Issuer did not respond' },
          roleMapping: {
            claimNameConfigured: false,
            mappingCount: 0,
            hasOwnerCapableMapping: false,
            status: 'not-configured',
            lastVerifiedAt: null,
            lastResolvedRoleName: null,
          },
          overallStatus: 'discovery-failed',
        },
      });
      useTestConnectionMutation.mockReturnValue({ mutateAsync: test, isPending: false });
      renderCard({ organizationId: 'org-1', canConfigure: true });

      const section = await screen.findByTestId('sso-connection-test');
      fireEvent.click(within(section).getByRole('button', { name: 'Test SSO Connection' }));

      expect(await within(section).findByText('Unreachable')).toBeInTheDocument();
      expect(within(section).getByText('Issuer did not respond')).toBeInTheDocument();
      expect(within(section).getByText('Not configured')).toBeInTheDocument();
    });

    it('shows an inline error when the test-connection call itself fails', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      const test = vi.fn().mockResolvedValue({ status: 404, body: { message: 'No SSO provider is configured' } });
      useTestConnectionMutation.mockReturnValue({ mutateAsync: test, isPending: false });
      renderCard({ organizationId: 'org-1', canConfigure: true });

      const section = await screen.findByTestId('sso-connection-test');
      fireEvent.click(within(section).getByRole('button', { name: 'Test SSO Connection' }));

      expect(await within(section).findByRole('alert')).toHaveTextContent('No SSO provider is configured');
    });

    it('disables the button and shows a pending label while the test is in flight', async () => {
      useProviderQuery.mockReturnValue(mockQuery(provider));
      useTestConnectionMutation.mockReturnValue({ mutateAsync: vi.fn(), isPending: true });
      renderCard({ organizationId: 'org-1', canConfigure: true });

      expect(await screen.findByRole('button', { name: 'Testing...' })).toBeDisabled();
    });
  });
});
