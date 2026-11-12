import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, useManufacturerQuery, useDeleteMutation } = vi.hoisted(() => ({
  navigate: vi.fn(),
  useManufacturerQuery: vi.fn(),
  useDeleteMutation: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: object) => ({ ...options, useParams: () => ({ manufacturerId: 'm-1' }) }),
  useNavigate: () => navigate,
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getManufacturer: { useQuery: useManufacturerQuery },
    deleteManufacturer: { useMutation: useDeleteMutation },
  },
}));

import { DeleteManufacturerRoute } from './delete';

function renderDialog() {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <DeleteManufacturerRoute />
    </QueryClientProvider>,
  );
  return { invalidate };
}

describe('DeleteManufacturerRoute', () => {
  const mutateAsync = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    mutateAsync.mockReset().mockResolvedValue({ status: 204 });
    useDeleteMutation.mockReturnValue({ mutateAsync, isPending: false });
    useManufacturerQuery.mockReturnValue({
      data: { status: 200, body: { id: 'm-1', name: 'Dell', deviceModelCount: 0 } },
    });
  });

  it('names the manufacturer in the confirmation', () => {
    renderDialog();

    expect(screen.getByRole('alertdialog', { name: 'Delete manufacturer: Dell' })).toBeInTheDocument();
  });

  it('keeps the delete button disabled until the manufacturer is loaded', () => {
    useManufacturerQuery.mockReturnValue({ data: undefined });
    renderDialog();

    expect(screen.getByRole('button', { name: 'Delete Manufacturer' })).toBeDisabled();
  });

  it('blocks the delete while the manufacturer still has device models', () => {
    useManufacturerQuery.mockReturnValue({
      data: { status: 200, body: { id: 'm-1', name: 'Dell', deviceModelCount: 3 } },
    });
    renderDialog();

    expect(screen.getByText(/still makes 3 device models/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Manufacturer' })).toBeDisabled();
  });

  it('deletes, refreshes the list and returns to it', async () => {
    const { invalidate } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Manufacturer' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/manufacturers' }));
    expect(mutateAsync).toHaveBeenCalledWith({ params: { id: 'm-1' }, body: {} });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['manufacturers'] });
  });

  it('cancelling returns to the detail page', async () => {
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({
        to: '/manufacturers/$manufacturerId',
        params: { manufacturerId: 'm-1' },
      }),
    );
    expect(mutateAsync).not.toHaveBeenCalled();
  });
});
