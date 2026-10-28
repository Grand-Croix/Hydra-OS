import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, useRegionQuery, useDeleteMutation, useIsInstanceOperator } = vi.hoisted(() => ({
  navigate: vi.fn(),
  useRegionQuery: vi.fn(),
  useDeleteMutation: vi.fn(),
  useIsInstanceOperator: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: object) => ({ ...options, useParams: () => ({ regionId: 'r-1' }) }),
  useNavigate: () => navigate,
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getRegion: { useQuery: useRegionQuery },
    deleteRegion: { useMutation: useDeleteMutation },
  },
}));
vi.mock('~/hooks/use-is-instance-operator', () => ({ useIsInstanceOperator }));

import { DeleteRegionRoute } from './delete';

const detail = { to: '/dcim/regions/$regionId', params: { regionId: 'r-1' } };

function renderDialog() {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <DeleteRegionRoute />
    </QueryClientProvider>,
  );
  return { invalidate };
}

describe('DeleteRegionRoute', () => {
  const mutateAsync = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    mutateAsync.mockReset().mockResolvedValue({ status: 204 });
    useDeleteMutation.mockReturnValue({ mutateAsync, isPending: false });
    useRegionQuery.mockReturnValue({ data: { status: 200, body: { id: 'r-1', name: 'North America' } } });
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: true, isPending: false });
  });

  it('names the region in the confirmation', () => {
    renderDialog();

    expect(screen.getByRole('alertdialog', { name: 'Delete region: North America' })).toBeInTheDocument();
  });

  it('sends a non-operator back to the detail page without a dialog', async () => {
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: false, isPending: false });

    renderDialog();

    await waitFor(() => expect(navigate).toHaveBeenCalledWith(detail));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('keeps the delete button disabled until the region is loaded', () => {
    useRegionQuery.mockReturnValue({ data: undefined });
    renderDialog();

    expect(screen.getByRole('button', { name: 'Delete Region' })).toBeDisabled();
  });

  it('deletes, refreshes the list and returns to it', async () => {
    const { invalidate } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Region' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/dcim/regions' }));
    expect(mutateAsync).toHaveBeenCalledWith({ params: { id: 'r-1' }, body: {} });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['regions'] });
  });

  it('cancelling returns to the detail page', async () => {
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith(detail));
    expect(mutateAsync).not.toHaveBeenCalled();
  });
});
