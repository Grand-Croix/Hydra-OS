import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, useManufacturerQuery, useUpdateMutation } = vi.hoisted(() => ({
  navigate: vi.fn(),
  useManufacturerQuery: vi.fn(),
  useUpdateMutation: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: object) => ({ ...options, useParams: () => ({ manufacturerId: 'm-1' }) }),
  useNavigate: () => navigate,
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getManufacturer: { useQuery: useManufacturerQuery },
    updateManufacturer: { useMutation: useUpdateMutation },
  },
}));

import { EditManufacturerPage } from './edit';

const manufacturer = {
  id: 'm-1',
  name: 'Dell',
  slug: 'dell',
  description: null,
  deviceModelCount: 0,
  createdAt: new Date('2026-09-01T00:00:00Z'),
  updatedAt: new Date('2026-09-01T00:00:00Z'),
};

function renderPage() {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <EditManufacturerPage />
    </QueryClientProvider>,
  );
  return { invalidate };
}

describe('EditManufacturerPage', () => {
  const mutateAsync = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    mutateAsync.mockReset().mockResolvedValue({ status: 200 });
    useUpdateMutation.mockReturnValue({ mutateAsync, isPending: false });
    useManufacturerQuery.mockReturnValue({ data: { status: 200, body: manufacturer }, isPending: false });
  });

  it('shows a skeleton while the manufacturer loads', () => {
    useManufacturerQuery.mockReturnValue({ data: undefined, isPending: true });

    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <EditManufacturerPage />
      </QueryClientProvider>,
    );

    expect(container.querySelector('.h-64')).toBeInTheDocument();
  });

  it('pre-fills the form from the loaded manufacturer', async () => {
    renderPage();

    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Dell'));
    expect(screen.getByLabelText('Slug')).toHaveValue('dell');
    expect(screen.getByLabelText('Description')).toHaveValue('');
  });

  it('saves the edited fields, refreshes list and detail, and returns to the detail page', async () => {
    const { invalidate } = renderPage();
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Dell'));

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Servers' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({
        to: '/manufacturers/$manufacturerId',
        params: { manufacturerId: 'm-1' },
      }),
    );
    expect(mutateAsync).toHaveBeenCalledWith({
      params: { id: 'm-1' },
      body: { name: 'Dell', slug: 'dell', description: 'Servers' },
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['manufacturers'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['manufacturer', 'm-1'] });
  });
});
