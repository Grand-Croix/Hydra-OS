import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useController, type Control, type FieldValues, type Path } from 'react-hook-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, useCreateMutation } = vi.hoisted(() => ({ navigate: vi.fn(), useCreateMutation: vi.fn() }));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => options,
  useNavigate: () => navigate,
}));

vi.mock('~/lib/api', () => ({ tsr: { createIpRange: { useMutation: useCreateMutation } } }));

function TextField<T extends FieldValues>({
  control,
  name,
  label,
}: {
  control: Control<T>;
  name: Path<T>;
  label?: string;
}) {
  const { field } = useController({ control, name });
  return <input aria-label={label} value={field.value} onChange={field.onChange} />;
}

vi.mock('~/components/fk-comboboxes', () => ({
  ZoneCombobox: (props: { control: Control; name: 'zoneId' }) => <TextField {...props} label="Zone" />,
  PrefixCombobox: (props: { control: Control; name: 'prefixId' }) => <TextField {...props} label="Prefix" />,
  PrefixRoleCombobox: (props: { control: Control; name: 'roleId' }) => <TextField {...props} label="Role" />,
  VrfCombobox: (props: { control: Control; name: 'vrfId' }) => <TextField {...props} label="VRF" />,
}));

import { CreateIpRangePage } from './create';

function renderPage() {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <CreateIpRangePage />
    </QueryClientProvider>,
  );
  return { invalidate };
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('CreateIpRangePage', () => {
  const mutateAsync = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    mutateAsync.mockReset().mockResolvedValue({ status: 201 });
    useCreateMutation.mockReturnValue({ mutateAsync, isPending: false });
  });

  it('sends the chosen zone and role with the range, then refreshes the list', async () => {
    const { invalidate } = renderPage();

    fill('Start Address', '10.0.0.10');
    fill('End Address', '10.0.0.20');
    fill('Zone', 'zone-1');
    fill('Prefix', 'prefix-1');
    fill('Role', 'role-1');
    fireEvent.click(screen.getByRole('button', { name: 'Create IP Range' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/ipam/ip-ranges' }));
    expect(mutateAsync).toHaveBeenCalledWith({
      body: {
        start: '10.0.0.10',
        end: '10.0.0.20',
        status: 'ACTIVE',
        purpose: undefined,
        prefixId: 'prefix-1',
        zoneId: 'zone-1',
        roleId: 'role-1',
        vrfId: undefined,
      },
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['ip-ranges'] });
  });

  it('sends no zone and no role when the range is unassigned', async () => {
    renderPage();

    fill('Start Address', '10.0.0.10');
    fill('End Address', '10.0.0.20');
    fill('Zone', 'null');
    fill('Prefix', 'prefix-1');
    fireEvent.click(screen.getByRole('button', { name: 'Create IP Range' }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(mutateAsync.mock.calls[0][0].body).toMatchObject({ zoneId: null, roleId: null, vrfId: undefined });
  });

  it('sends a chosen VRF', async () => {
    renderPage();

    fill('Start Address', '10.0.0.10');
    fill('End Address', '10.0.0.20');
    fill('Zone', 'zone-1');
    fill('Prefix', 'prefix-1');
    fill('VRF', 'vrf-1');
    fireEvent.click(screen.getByRole('button', { name: 'Create IP Range' }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    expect(mutateAsync.mock.calls[0][0].body).toMatchObject({ vrfId: 'vrf-1' });
  });
});
