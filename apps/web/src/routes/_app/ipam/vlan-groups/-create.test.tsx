import { VLAN_VID_MAX, VLAN_VID_MIN } from '@repo/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useController, type Control } from 'react-hook-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, useCreateMutation, useZonesQuery } = vi.hoisted(() => ({
  navigate: vi.fn(),
  useCreateMutation: vi.fn(),
  useZonesQuery: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => options,
  useNavigate: () => navigate,
}));

vi.mock('~/lib/api', () => ({ tsr: { createVlanGroup: { useMutation: useCreateMutation } } }));

function ZoneField({
  control,
  name,
  disabled,
  description,
}: {
  control: Control;
  name: 'zoneId';
  disabled?: boolean;
  description?: string;
}) {
  const { field, fieldState } = useController({ control, name });
  return (
    <>
      <input aria-label="Zone" value={field.value} onChange={field.onChange} disabled={disabled} />
      {description && <p>{description}</p>}
      {fieldState.error && <p>{fieldState.error.message}</p>}
    </>
  );
}

vi.mock('~/components/fk-comboboxes', () => ({ ZoneCombobox: ZoneField, useZoneSearchQuery: useZonesQuery }));

import { CreateVlanGroupPage } from './create';

const ZONE_ID = '3f8b2c1e-7d4a-4f6b-9a2e-1c5d8e0f4a7b';
const ZONES_FAILED = 'Could not load your zones. Refresh the page to try again.';

function renderPage() {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <CreateVlanGroupPage />
    </QueryClientProvider>,
  );
  return { invalidate };
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('CreateVlanGroupPage', () => {
  const mutateAsync = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    mutateAsync.mockReset().mockResolvedValue({ status: 201 });
    useCreateMutation.mockReturnValue({ mutateAsync, isPending: false });
    useZonesQuery.mockReturnValue({
      data: { status: 200, body: { data: [{ id: ZONE_ID, name: 'zone-a' }] } },
      isPending: false,
      isError: false,
      error: null,
    });
  });

  it('creates the group in the picked zone and returns to the list', async () => {
    const { invalidate } = renderPage();

    expect(useZonesQuery).toHaveBeenCalledWith('');
    expect(screen.getByLabelText('Zone')).toBeEnabled();
    expect(screen.queryByText(ZONES_FAILED)).not.toBeInTheDocument();

    fill('Name', 'tenant-vlans');
    fill('Zone', ZONE_ID);
    fireEvent.click(screen.getByRole('button', { name: 'Create VLAN Group' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/ipam/vlan-groups' }));
    expect(mutateAsync).toHaveBeenCalledWith({
      body: { name: 'tenant-vlans', description: null, zoneId: ZONE_ID, minVid: VLAN_VID_MIN, maxVid: VLAN_VID_MAX },
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['vlan-groups'] });
  });

  it('blocks a submit without a zone, since the API rejects zoneless groups', async () => {
    renderPage();

    fill('Name', 'tenant-vlans');
    fireEvent.click(screen.getByRole('button', { name: 'Create VLAN Group' }));

    expect(await screen.findByText('Select a zone')).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('disables the zone picker and explains why when zones fail to load', () => {
    useZonesQuery.mockReturnValue({ data: undefined, isPending: false, isError: true, error: new Error('fail') });
    renderPage();

    expect(screen.getByLabelText('Zone')).toBeDisabled();
    expect(screen.getByText(ZONES_FAILED)).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toBeEnabled();
  });

  it('still blocks a zoneless submit while zones are failed', async () => {
    useZonesQuery.mockReturnValue({ data: undefined, isPending: false, isError: true, error: new Error('fail') });
    renderPage();

    fill('Name', 'tenant-vlans');
    fireEvent.click(screen.getByRole('button', { name: 'Create VLAN Group' }));

    expect(await screen.findByText('Select a zone')).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('disables the zone picker without a failure message while zones load', () => {
    useZonesQuery.mockReturnValue({ data: undefined, isPending: true, isError: false, error: null });
    renderPage();

    expect(screen.getByLabelText('Zone')).toBeDisabled();
    expect(screen.queryByText(ZONES_FAILED)).not.toBeInTheDocument();
  });

  it('treats a non-200 zones response as a failure', () => {
    useZonesQuery.mockReturnValue({
      data: { status: 500, body: {} },
      isPending: false,
      isError: false,
      error: null,
    });
    renderPage();

    expect(screen.getByLabelText('Zone')).toBeDisabled();
    expect(screen.getByText(ZONES_FAILED)).toBeInTheDocument();
  });
});
