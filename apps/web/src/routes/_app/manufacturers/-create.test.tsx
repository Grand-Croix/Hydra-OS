import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, useCreateMutation } = vi.hoisted(() => ({ navigate: vi.fn(), useCreateMutation: vi.fn() }));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => options,
  useNavigate: () => navigate,
}));

vi.mock('~/lib/api', () => ({ tsr: { createManufacturer: { useMutation: useCreateMutation } } }));

import { CreateManufacturerPage } from './create';

function renderPage() {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <CreateManufacturerPage />
    </QueryClientProvider>,
  );
  return { invalidate };
}

describe('CreateManufacturerPage', () => {
  const mutateAsync = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    mutateAsync.mockReset().mockResolvedValue({ status: 201 });
    useCreateMutation.mockReturnValue({ mutateAsync, isPending: false });
  });

  it('requires a name before submitting', async () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Create Manufacturer' }));

    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('sends blank slug and description as null, then refreshes the list and returns to it', async () => {
    const { invalidate } = renderPage();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Dell' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Manufacturer' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/manufacturers' }));
    expect(mutateAsync).toHaveBeenCalledWith({ body: { name: 'Dell', slug: null, description: null } });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['manufacturers'] });
  });
});
