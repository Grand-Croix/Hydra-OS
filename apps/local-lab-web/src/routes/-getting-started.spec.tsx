// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AppLink } from '@/contract';

const mocks = vi.hoisted(() => ({ links: [] as AppLink[], refetchInterval: undefined as unknown }));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  createFileRoute: () => () => ({}),
}));
vi.mock('@/lib/api', () => ({
  tsr: {
    listAppLinks: {
      useQuery: (opts: { refetchInterval?: unknown }) => {
        mocks.refetchInterval = opts.refetchInterval;
        return { isLoading: false, isError: false, data: { status: 200, body: mocks.links } };
      },
    },
  },
}));
vi.mock('@/lib/use-poll', () => ({ usePoll: (ms: number) => ms }));

import { GettingStartedPage } from './getting-started';

const docs = (over: Partial<AppLink> = {}): AppLink => ({
  id: 'docs',
  label: 'Docs',
  path: '/',
  port: 20517,
  ready: true,
  loopback: true,
  ...over,
});

const hubWeb: AppLink = { id: 'hub-web', label: 'Hub', path: '/', port: 5173, ready: true, loopback: false };

afterEach(() => {
  cleanup();
  mocks.links = [];
  mocks.refetchInterval = undefined;
});

describe('GettingStartedPage', () => {
  it('links the self-hosting guide on the docs port once the docs site is ready', () => {
    mocks.links = [hubWeb, docs()];
    render(<GettingStartedPage />);

    const link = screen.getByRole('link', { name: /open the self-hosting guide/i });
    expect(link.getAttribute('href')).toBe('http://localhost:20517/self-host/docker-compose');
    expect(screen.queryByText(/pnpm --filter @repo\/docs dev/)).toBeNull();
  });

  it('says the docs site is starting, offers no link and polls until it is ready', () => {
    mocks.links = [hubWeb, docs({ ready: false })];
    render(<GettingStartedPage />);

    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText(/docs site is starting/i)).toBeDefined();
    expect(mocks.refetchInterval).toBe(5000);
    expect(screen.queryByText(/pnpm --filter @repo\/docs dev/)).toBeNull();
  });

  it('names the docs knob without claiming it is off when no docs link exists', () => {
    mocks.links = [hubWeb];
    render(<GettingStartedPage />);

    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText(/lists no docs process/i)).toBeDefined();
    expect(screen.queryByText(/turned off/i)).toBeNull();
    expect(screen.getByText('stack.docs.enable')).toBeDefined();
    expect(screen.queryByText(/pnpm --filter @repo\/docs dev/)).toBeNull();
  });
});
