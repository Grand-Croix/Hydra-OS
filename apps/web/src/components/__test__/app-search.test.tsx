import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(() => {
  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  Element.prototype.scrollIntoView = vi.fn();
});

const navigateSpy = vi.fn();

const pluginSearch = vi.hoisted(
  (): { groups: PluginSearchGroup[]; failedPluginIds: string[]; isFetching: boolean } => ({
    groups: [],
    failedPluginIds: [],
    isFetching: false,
  }),
);

vi.mock('~/plugin-host/use-plugin-search', () => ({ usePluginSearch: () => pluginSearch }));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateSpy,
}));

vi.mock('~/lib/nav', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/lib/nav')>();
  return {
    ...actual,
    openNavPopup: vi.fn(),
    notifyNavPopupResult: vi.fn(),
  };
});

import type { FlatLeaf } from '@repo/ui/lib/nav';
import { openNavPopup } from '~/lib/nav';
import type { PluginSearchGroup } from '~/plugin-host/use-plugin-search';
import { AppSearch, AppSearchProvider, AppSearchTrigger } from '../app-search';

const Icon = () => null;

const leaves: FlatLeaf[] = [
  { title: 'Servers', url: '/servers', icon: Icon, sectionTitle: 'Rentals' },
  { title: 'Clusters', url: '/clusters', icon: Icon, sectionTitle: 'Infrastructure' },
  { title: 'Docs', url: '/help/docs', icon: Icon, sectionTitle: null },
];

function renderSearch(extraLeaves: FlatLeaf[] = []) {
  return render(
    <AppSearchProvider>
      <AppSearchTrigger />
      <AppSearch leaves={[...leaves, ...extraLeaves]} />
    </AppSearchProvider>,
  );
}

describe('AppSearch', () => {
  afterEach(() => {
    vi.clearAllMocks();
    pluginSearch.groups = [];
    pluginSearch.failedPluginIds = [];
    pluginSearch.isFetching = false;
  });

  it('opens from the Search trigger and lists leaves until the query filters them', async () => {
    renderSearch();

    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));

    expect(await screen.findByPlaceholderText('Jump to page...')).toBeInTheDocument();
    expect(screen.getByText('Servers')).toBeInTheDocument();
    expect(screen.getByText('Clusters')).toBeInTheDocument();
    expect(screen.getByText('Docs')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Jump to page...'), { target: { value: 'serv' } });
    expect(screen.getByText('Servers')).toBeInTheDocument();
    expect(screen.queryByText('Clusters')).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Jump to page...'), { target: { value: 'infra' } });
    expect(screen.getByText('Clusters')).toBeInTheDocument();
    expect(screen.queryByText('Servers')).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Jump to page...'), { target: { value: '/help' } });
    expect(screen.getByText('Docs')).toBeInTheDocument();
    expect(screen.queryByText('Servers')).not.toBeInTheDocument();
  });

  it('navigates to an internal leaf and closes', async () => {
    renderSearch();
    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));
    expect(await screen.findByText('Servers')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Servers'));

    expect(navigateSpy).toHaveBeenCalledWith({ to: '/servers' });
    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Jump to page...')).not.toBeInTheDocument();
    });
  });

  it('clears the query when the palette closes', async () => {
    renderSearch();
    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));
    const input = await screen.findByPlaceholderText('Jump to page...');
    fireEvent.change(input, { target: { value: 'serv' } });
    expect(screen.queryByText('Clusters')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Jump to page...')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));
    expect(await screen.findByPlaceholderText('Jump to page...')).toHaveValue('');
    expect(screen.getByText('Servers')).toBeInTheDocument();
    expect(screen.getByText('Clusters')).toBeInTheDocument();
  });

  it('opens on Cmd+K', async () => {
    renderSearch();
    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    expect(await screen.findByPlaceholderText('Jump to page...')).toBeInTheDocument();
  });

  it('closes on Cmd+K', async () => {
    renderSearch();
    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    expect(await screen.findByPlaceholderText('Jump to page...')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Jump to page...')).not.toBeInTheDocument();
    });
  });

  it('clears the query on Cmd+K close', async () => {
    renderSearch();
    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    const input = await screen.findByPlaceholderText('Jump to page...');
    fireEvent.change(input, { target: { value: 'serv' } });
    expect(input).toHaveValue('serv');

    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Jump to page...')).not.toBeInTheDocument();
    });

    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    expect(await screen.findByPlaceholderText('Jump to page...')).toHaveValue('');
  });

  it('opens an external leaf in a new tab and closes the palette', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    renderSearch([
      { title: 'Status', url: 'https://status.example.com', icon: Icon, sectionTitle: 'Help', external: true },
    ]);
    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));
    fireEvent.click(await screen.findByText('Status'));
    expect(openSpy).toHaveBeenCalledWith('https://status.example.com', '_blank', 'noopener,noreferrer');
    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Jump to page...')).not.toBeInTheDocument();
    });
    openSpy.mockRestore();
  });

  it('opens a popup leaf and closes the palette', async () => {
    renderSearch([{ title: 'Console', url: '/console', icon: Icon, sectionTitle: 'Tools', popup: true }]);
    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));
    fireEvent.click(await screen.findByText('Console'));
    expect(openNavPopup).toHaveBeenCalledWith('/console');
    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Jump to page...')).not.toBeInTheDocument();
    });
  });

  it('silently drops an untrusted URL', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    renderSearch([{ title: 'Evil', url: 'javascript:alert(1)', icon: Icon, sectionTitle: 'Nope' }]);
    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));
    fireEvent.click(await screen.findByText('Evil'));
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });

  it('clears a non-empty query on Escape without closing the palette', async () => {
    renderSearch();
    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));
    const input = await screen.findByPlaceholderText('Jump to page...');
    fireEvent.change(input, { target: { value: 'serv' } });
    expect(input).toHaveValue('serv');
    expect(screen.queryByText('Clusters')).not.toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'Escape' });

    expect(input).toHaveValue('');
    expect(screen.getByPlaceholderText('Jump to page...')).toBeInTheDocument();
    expect(screen.getByText('Servers')).toBeInTheDocument();
    expect(screen.getByText('Clusters')).toBeInTheDocument();
  });

  it('shows plugin groups after the pages', async () => {
    pluginSearch.groups = [
      { group: 'Racks', results: [{ pluginId: 'racks', group: 'Racks', label: 'Rack A1', to: '/racks/a1' }] },
    ];
    renderSearch();
    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));
    fireEvent.change(await screen.findByPlaceholderText('Jump to page...'), { target: { value: 'serv' } });

    const page = screen.getByText('Servers');
    const result = screen.getByText('Rack A1');

    expect(screen.getByText('Racks (1)')).toBeInTheDocument();
    expect(page.compareDocumentPosition(result) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows a disabled row for a failed provider', async () => {
    pluginSearch.failedPluginIds = ['racks'];
    renderSearch();
    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));
    fireEvent.change(await screen.findByPlaceholderText('Jump to page...'), { target: { value: 'serv' } });

    expect(screen.getByText('Search failed: racks').closest('[cmdk-item]')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Servers')).toBeInTheDocument();
  });

  it('navigates to a plugin result and closes the dialog', async () => {
    pluginSearch.groups = [
      { group: 'Racks', results: [{ pluginId: 'racks', group: 'Racks', label: 'Rack A1', to: '/racks/a1' }] },
    ];
    renderSearch();
    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));
    fireEvent.change(await screen.findByPlaceholderText('Jump to page...'), { target: { value: 'rack' } });

    fireEvent.click(screen.getByText('Rack A1'));

    expect(navigateSpy).toHaveBeenCalledWith({ to: '/racks/a1' });
    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Jump to page...')).not.toBeInTheDocument();
    });
  });

  it('shows the empty state only when pages and plugin groups are both empty', async () => {
    renderSearch();
    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));
    const input = await screen.findByPlaceholderText('Jump to page...');
    fireEvent.change(input, { target: { value: 'zzzz' } });
    expect(screen.getByText('No results found.')).toBeInTheDocument();

    pluginSearch.groups = [
      { group: 'Racks', results: [{ pluginId: 'racks', group: 'Racks', label: 'Rack Z9', to: '/racks/z9' }] },
    ];
    fireEvent.change(input, { target: { value: 'zzzzz' } });

    expect(screen.getByText('Rack Z9')).toBeInTheDocument();
    expect(screen.queryByText('No results found.')).not.toBeInTheDocument();
  });

  it('shows a searching row and no empty state while a provider is loading', async () => {
    pluginSearch.isFetching = true;
    renderSearch();
    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));
    fireEvent.change(await screen.findByPlaceholderText('Jump to page...'), { target: { value: 'zzzz' } });

    expect(screen.getByText('Searching…').closest('[cmdk-item]')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByText('No results found.')).not.toBeInTheDocument();
  });

  it('shows the empty state when the providers settle with no result', async () => {
    pluginSearch.isFetching = true;
    renderSearch();
    fireEvent.click(screen.getByRole('button', { name: /jump to anything/i }));
    const input = await screen.findByPlaceholderText('Jump to page...');
    fireEvent.change(input, { target: { value: 'zzzz' } });
    expect(screen.queryByText('No results found.')).not.toBeInTheDocument();

    pluginSearch.isFetching = false;
    fireEvent.change(input, { target: { value: 'zzzzz' } });

    expect(screen.getByText('No results found.')).toBeInTheDocument();
    expect(screen.queryByText('Searching…')).not.toBeInTheDocument();
  });
});
