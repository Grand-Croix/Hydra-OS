import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, useCreateMutation, useIsInstanceOperator } = vi.hoisted(() => ({
  navigate: vi.fn(),
  useCreateMutation: vi.fn(),
  useIsInstanceOperator: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => options,
  useNavigate: () => navigate,
}));

vi.mock('~/lib/api', () => ({ tsr: { createRegion: { useMutation: useCreateMutation } } }));
vi.mock('~/hooks/use-is-instance-operator', () => ({ useIsInstanceOperator }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from 'sonner';
import { CreateRegionPage } from './create';

const BOUNDARY = {
  type: 'MultiPolygon',
  coordinates: [
    [
      [
        [-10, 35],
        [40, 35],
        [40, 60],
        [-10, 60],
        [-10, 35],
      ],
    ],
  ],
};

function renderPage() {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const { container } = render(
    <QueryClientProvider client={queryClient}>
      <CreateRegionPage />
    </QueryClientProvider>,
  );
  return { invalidate, container };
}

describe('CreateRegionPage', () => {
  const mutateAsync = vi.fn();

  beforeEach(() => {
    vi.mocked(toast.error).mockReset();
    navigate.mockReset();
    mutateAsync.mockReset().mockResolvedValue({ status: 201 });
    useCreateMutation.mockReturnValue({ mutateAsync, isPending: false });
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: true, isPending: false });
  });

  it('shows a skeleton while the capability loads', () => {
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: false, isPending: true });

    const { container } = renderPage();

    expect(container.querySelector('.h-64')).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('sends a non-operator back to the list', async () => {
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: false, isPending: false });

    renderPage();

    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/dcim/regions' }));
    expect(screen.queryByRole('button', { name: 'Create Region' })).toBeNull();
  });

  it('requires a name before submitting', async () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Create Region' }));

    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('submits the parsed numbers and boundary, then refreshes the list and returns to it', async () => {
    const { invalidate } = renderPage();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'EMEA' } });
    fireEvent.change(screen.getByLabelText('Priority'), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText('Boundary (GeoJSON MultiPolygon)'), {
      target: { value: JSON.stringify(BOUNDARY) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Region' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/dcim/regions' }));
    expect(mutateAsync).toHaveBeenCalledWith({
      body: {
        name: 'EMEA',
        slug: null,
        description: null,
        color: null,
        priority: 50,
        centroidLat: 0,
        centroidLng: 0,
        boundary: BOUNDARY,
      },
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['regions'] });
  });

  it('tells the operator the boundary needs a polygon and skips the request', async () => {
    renderPage();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'EMEA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Region' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Boundary needs at least one polygon'));
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps the form and skips the request when the boundary is not a MultiPolygon', async () => {
    renderPage();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'EMEA' } });
    fireEvent.change(screen.getByLabelText('Boundary (GeoJSON MultiPolygon)'), {
      target: { value: '{"type":"Point"}' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Region' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Create Region' })).toBeInTheDocument());
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
