import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, useFacilityQuery, useDeleteMutation, useIsInstanceOperator } = vi.hoisted(() => ({
  navigate: vi.fn(),
  useFacilityQuery: vi.fn(),
  useDeleteMutation: vi.fn(),
  useIsInstanceOperator: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: object) => ({ ...options, useParams: () => ({ facilityId: 'f-1' }) }),
  useNavigate: () => navigate,
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getFacility: { useQuery: useFacilityQuery },
    deleteFacility: { useMutation: useDeleteMutation },
  },
}));
vi.mock('~/hooks/use-is-instance-operator', () => ({ useIsInstanceOperator }));

import { DeleteFacilityRoute } from './delete';

const detail = { to: '/dcim/facilities/$facilityId', params: { facilityId: 'f-1' } };

function renderDialog() {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <DeleteFacilityRoute />
    </QueryClientProvider>,
  );
  return { invalidate };
}

describe('DeleteFacilityRoute', () => {
  const mutateAsync = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    mutateAsync.mockReset().mockResolvedValue({ status: 204 });
    useDeleteMutation.mockReturnValue({ mutateAsync, isPending: false });
    useFacilityQuery.mockReturnValue({ data: { status: 200, body: { id: 'f-1', name: 'Equinix' } } });
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: true, isPending: false });
  });

  it('names the facility in the confirmation', () => {
    renderDialog();

    expect(screen.getByRole('alertdialog', { name: 'Delete facility: Equinix' })).toBeInTheDocument();
  });

  it('sends a non-operator back to the detail page without a dialog', async () => {
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: false, isPending: false });

    renderDialog();

    await waitFor(() => expect(navigate).toHaveBeenCalledWith(detail));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('shows no dialog while the operator check is pending', () => {
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: false, isPending: true });

    renderDialog();

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('deletes, refreshes the list and returns to it', async () => {
    const { invalidate } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Facility' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/dcim/facilities' }));
    expect(mutateAsync).toHaveBeenCalledWith({ params: { facilityId: 'f-1' }, body: {} });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['facilities'] });
  });
});
