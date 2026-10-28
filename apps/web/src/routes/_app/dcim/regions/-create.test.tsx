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

import { CreateRegionPage } from './create';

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
        boundary: { type: 'MultiPolygon', coordinates: [] },
      },
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['regions'] });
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
