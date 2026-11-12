import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadRouteChunks } from '~/test/preload-route-chunks';

const { getWebhook } = vi.hoisted(() => ({ getWebhook: vi.fn() }));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  createFileRoute: () => (options: object) => ({ options }),
  useNavigate: () => vi.fn(),
  useParams: () => ({ webhookId: 'w-404' }),
}));

vi.mock('~/lib/api', () => {
  const mutation = { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) };
  return { tsr: { getWebhook: { useQuery: getWebhook }, updateWebhook: mutation, deleteWebhook: mutation } };
});

import { Route as DeleteRoute } from './delete.$webhookId';
import { Route as EditRoute } from './edit.$webhookId';

await preloadRouteChunks(EditRoute, DeleteRoute);

function renderPage(Page: ComponentType | undefined) {
  if (!Page) throw new Error('webhook route has no component');
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Page />
    </QueryClientProvider>,
  );
}

describe('webhook edit and delete dialogs for a missing webhook', () => {
  beforeEach(() => {
    getWebhook.mockReturnValue({ data: { status: 404, body: { message: 'Webhook not found' } }, isPending: false });
  });

  it('edit shows not-found and no form', () => {
    renderPage(EditRoute.options.component);

    expect(screen.getByText('Webhook not found.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Webhook URL')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument();
  });

  it('delete shows not-found with a close button and no confirmation', () => {
    renderPage(DeleteRoute.options.component);

    expect(screen.getByText('Webhook not found.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Webhook Endpoint')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Webhook' })).not.toBeInTheDocument();
  });
});
