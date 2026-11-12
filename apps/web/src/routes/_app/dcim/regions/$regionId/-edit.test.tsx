import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, routerInvalidate, useRegionQuery, useUpdateMutation, useIsInstanceOperator } = vi.hoisted(() => ({
  navigate: vi.fn(),
  routerInvalidate: vi.fn(),
  useRegionQuery: vi.fn(),
  useUpdateMutation: vi.fn(),
  useIsInstanceOperator: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: object) => ({ ...options, useParams: () => ({ regionId: 'r-1' }) }),
  useNavigate: () => navigate,
  useRouter: () => ({ invalidate: routerInvalidate }),
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getRegion: { useQuery: useRegionQuery },
    updateRegion: { useMutation: useUpdateMutation },
  },
}));
vi.mock('~/hooks/use-is-instance-operator', () => ({ useIsInstanceOperator }));

import { EditRegionPage } from './edit';

const region = {
  id: 'r-1',
  name: 'North America',
  slug: 'north-america',
  description: null,
  color: '#3b82f6',
  priority: 100,
  centroidLat: 40,
  centroidLng: -100,
  boundary: { type: 'MultiPolygon', coordinates: [] },
  zoneCount: 2,
  createdAt: new Date('2026-09-01T00:00:00Z'),
  updatedAt: new Date('2026-09-01T00:00:00Z'),
};

function renderPage() {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const { container } = render(
    <QueryClientProvider client={queryClient}>
      <EditRegionPage />
    </QueryClientProvider>,
  );
  return { invalidate, container };
}

describe('EditRegionPage', () => {
  const mutateAsync = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    mutateAsync.mockReset().mockResolvedValue({ status: 200 });
    useUpdateMutation.mockReturnValue({ mutateAsync, isPending: false });
    useRegionQuery.mockReturnValue({ data: { status: 200, body: region }, isPending: false });
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: true, isPending: false });
  });

  it('shows a skeleton while the region loads', () => {
    useRegionQuery.mockReturnValue({ data: undefined, isPending: true });

    const { container } = renderPage();

    expect(container.querySelector('.h-64')).toBeInTheDocument();
  });

  it('sends a non-operator back to the detail page', async () => {
    useIsInstanceOperator.mockReturnValue({ isInstanceOperator: false, isPending: false });

    renderPage();

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: '/dcim/regions/$regionId', params: { regionId: 'r-1' } }),
    );
    expect(screen.queryByRole('button', { name: 'Save Changes' })).toBeNull();
  });

  it('pre-fills the form from the loaded region', async () => {
    renderPage();

    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('North America'));
    expect(screen.getByLabelText('Slug')).toHaveValue('north-america');
    expect(screen.getByLabelText('Priority')).toHaveValue('100');
    expect(screen.getByLabelText('Centroid latitude')).toHaveValue('40');
  });

  it('sends only the dirty fields, refreshes list and detail, and returns to the detail page', async () => {
    const { invalidate } = renderPage();
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('North America'));

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Canada, US and Mexico' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: '/dcim/regions/$regionId', params: { regionId: 'r-1' } }),
    );
    expect(mutateAsync).toHaveBeenCalledWith({
      params: { id: 'r-1' },
      body: { description: 'Canada, US and Mexico' },
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['regions'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['region', 'r-1'] });
    expect(routerInvalidate).toHaveBeenCalled();
  });
});
