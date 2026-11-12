import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Suspense, type ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { validateStack, createStack, navigate } = vi.hoisted(() => ({
  validateStack: vi.fn(),
  createStack: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getZones: { useQuery: () => ({ data: undefined }) },
    validateStack: { useMutation: () => ({ mutateAsync: validateStack, isPending: false }) },
    createStack: { useMutation: () => ({ mutateAsync: createStack, isPending: false }) },
  },
}));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  createFileRoute: () => (options: { component: ComponentType }) => ({ options }),
  useNavigate: () => navigate,
}));

import { Route } from './create';

const ApiError = (status: number, message: string) => ({ status, body: { message }, headers: new Headers() });

async function renderCreatePage() {
  const Page = Route.options.component;
  if (!Page) throw new Error('create route has no component');
  if ('preload' in Page && typeof Page.preload === 'function') await Page.preload();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Suspense fallback={null}>
        <Page />
      </Suspense>
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText('Stack spec (YAML)', {}, { timeout: 10_000 }), {
    target: { value: 'kind: Stack' },
  });
}

describe('create stack page', { timeout: 30_000 }, () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the hub message when validate is rejected with a declared 400', async () => {
    validateStack.mockRejectedValue(ApiError(400, 'supply exactly one of yaml, image, or spec'));
    await renderCreatePage();

    fireEvent.click(screen.getByRole('button', { name: 'Validate' }));

    expect(await screen.findByText('Validation failed')).toBeTruthy();
    expect(screen.getByText(/supply exactly one of yaml, image, or spec/)).toBeTruthy();
  });

  it('shows the hub message and stays on the page when create is rejected', async () => {
    createStack.mockRejectedValue(ApiError(400, 'structural: metadata.name is required'));
    await renderCreatePage();

    fireEvent.click(screen.getByRole('button', { name: 'Create Stack' }));

    expect(await screen.findByText(/structural: metadata.name is required/)).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('opens the new stack after a successful create', async () => {
    createStack.mockResolvedValue({
      status: 201,
      body: { id: 'stack-9', name: 'demo', phase: 'Pending', converged: false },
    });
    await renderCreatePage();

    fireEvent.click(screen.getByRole('button', { name: 'Create Stack' }));

    await vi.waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: '/stacks/$stackId', params: { stackId: 'stack-9' } }),
    );
  });
});
