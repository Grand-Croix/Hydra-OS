import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, useColocationQuery, useDeleteMutation, useIsInstanceOperator } = vi.hoisted(() => ({
  navigate: vi.fn(),
  useColocationQuery: vi.fn(),
  useDeleteMutation: vi.fn(),
  useIsInstanceOperator: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: object) => ({
    ...options,
    useParams: () => ({ facilityId: 'f-1', colocationId: 'c-1' }),
  }),
  useNavigate: () => navigate,
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getColocation: { useQuery: useColocationQuery },
    deleteColocation: { useMutation: useDeleteMutation },
  },
}));
vi.mock('~/hooks/use-is-instance-operator', () => ({ useIsInstanceOperator }));

import { DeleteColocationRoute } from './delete';

const params = { facilityId: 'f-1', colocationId: 'c-1' };
const detail = { to: '/dcim/facilities/$facilityId/colocations/$colocationId', params };

function renderDialog() {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <DeleteColocationRoute />
    </QueryClientProvider>,
  );
  return { invalidate };
}

describe('DeleteColocationRoute', () => {
  const mutateAsync = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    mutateAsync.mockReset().mockResolvedValue({ status: 204 });
    useDeleteMutation.mockReturnValue({ mutateAsync, isPending: false });
    useColocationQuery.mockReturnValue({ data: { status: 200, body: { id: 'c-1', name: 'Hall B' } } });
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: true, isPending: false });
  });

  it('names the colocation in the confirmation', () => {
    renderDialog();

    expect(screen.getByRole('alertdialog', { name: 'Delete colocation: Hall B' })).toBeInTheDocument();
  });

  it('sends a non-operator back to the colocation page without a dialog', async () => {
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

  it('deletes, refreshes the facility and returns to its colocations', async () => {
    const { invalidate } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Colocation' }));

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({
        to: '/dcim/facilities/$facilityId/colocations',
        params: { facilityId: 'f-1' },
      }),
    );
    expect(mutateAsync).toHaveBeenCalledWith({ params, body: {} });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['colocations', 'f-1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['facility', 'f-1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['facilities'] });
  });
});
