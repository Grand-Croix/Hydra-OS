import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useStatusQuery, suggestionsQuery, resolveQuery } = vi.hoisted(() => ({
  useStatusQuery: vi.fn(),
  suggestionsQuery: vi.fn(),
  resolveQuery: vi.fn(),
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getGeocodingStatus: { useQuery: useStatusQuery },
    getGeocodingSuggestions: { query: suggestionsQuery },
    resolveGeocodingSuggestion: { query: resolveQuery },
  },
}));

import { AddressAutocomplete } from '../address-autocomplete';

const BROWSER_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

function typeQuery(value: string) {
  fireEvent.change(screen.getByLabelText('Search address'), { target: { value } });
}

interface ApiResponse {
  status: number;
  body: unknown;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => Promise<void>;
  reject: (reason: Error) => Promise<void>;
}

function deferred<T>(): Deferred<T> {
  let resolvePromise: (value: T) => void = () => undefined;
  let rejectPromise: (reason: Error) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return {
    promise,
    resolve: async (value) => {
      await act(async () => {
        resolvePromise(value);
        await promise;
      });
    },
    reject: async (reason) => {
      await act(async () => {
        rejectPromise(reason);
        await promise.catch(() => undefined);
      });
    },
  };
}

const RESOLVE_FAILURES = [
  {
    failure: 'an HTTP error',
    settle: (pending: Deferred<ApiResponse>) => pending.resolve({ status: 503, body: {} }),
    message: 'Address lookup failed (HTTP 503)',
  },
  {
    failure: 'a network error',
    settle: (pending: Deferred<ApiResponse>) => pending.reject(new Error('network down')),
    message: 'network down',
  },
];

describe('AddressAutocomplete', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useStatusQuery.mockReturnValue({ data: { status: 200, body: { available: true } } });
  });

  it('renders nothing when no geocoder is bound', () => {
    useStatusQuery.mockReturnValue({ data: { status: 200, body: { available: false } } });

    const { container } = render(<AddressAutocomplete onResolved={vi.fn()} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('shows the geocoder attribution under the suggestions', async () => {
    useStatusQuery.mockReturnValue({
      data: { status: 200, body: { available: true, attribution: 'Powered by Acme' } },
    });
    suggestionsQuery.mockResolvedValue({ status: 200, body: [{ id: 'place-1', label: '10 Downing St, London' }] });
    render(<AddressAutocomplete onResolved={vi.fn()} />);

    typeQuery('10 Down');
    await screen.findByRole('button', { name: '10 Downing St, London' });

    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[1]).toHaveTextContent('Powered by Acme');
    expect(items[1]).toHaveAttribute('translate', 'no');
  });

  it('shows no attribution when the geocoder has none', async () => {
    suggestionsQuery.mockResolvedValue({ status: 200, body: [{ id: 'place-1', label: '10 Downing St, London' }] });
    render(<AddressAutocomplete onResolved={vi.fn()} />);

    typeQuery('10 Down');
    await screen.findByRole('button', { name: '10 Downing St, London' });

    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(1);
  });

  it('applies the address of a one-step pick, then the resolved timezone', async () => {
    suggestionsQuery.mockResolvedValue({
      status: 200,
      body: [{ id: '1 Main St, Springfield', label: '1 Main St, Springfield', address: { city: 'Springfield' } }],
    });
    resolveQuery.mockResolvedValue({ status: 200, body: { timezone: 'America/Chicago' } });
    const onResolved = vi.fn();
    render(<AddressAutocomplete onResolved={onResolved} />);

    typeQuery('1 Main');
    fireEvent.click(await screen.findByRole('button', { name: '1 Main St, Springfield' }));

    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(3));
    expect(onResolved.mock.calls.map(([address]) => address)).toEqual([
      { timezone: BROWSER_TIMEZONE },
      { city: 'Springfield' },
      { timezone: 'America/Chicago' },
    ]);
  });

  it('applies a two-step pick once the hub resolves it', async () => {
    suggestionsQuery.mockResolvedValue({ status: 200, body: [{ id: 'place-1', label: '10 Downing St, London' }] });
    resolveQuery.mockResolvedValue({
      status: 200,
      body: { addressLineOne: '10 Downing Street', city: 'London', timezone: 'Europe/London' },
    });
    const onResolved = vi.fn();
    render(<AddressAutocomplete onResolved={onResolved} />);

    typeQuery('10 Down');
    fireEvent.click(await screen.findByRole('button', { name: '10 Downing St, London' }));

    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(2));
    expect(onResolved.mock.calls.map(([address]) => address)).toEqual([
      { timezone: BROWSER_TIMEZONE },
      { addressLineOne: '10 Downing Street', city: 'London', timezone: 'Europe/London' },
    ]);
  });

  it('resolves with the search token and rotates the token after a pick', async () => {
    suggestionsQuery.mockResolvedValue({ status: 200, body: [{ id: 'place-1', label: '10 Downing St, London' }] });
    resolveQuery.mockResolvedValue({ status: 200, body: {} });
    render(<AddressAutocomplete onResolved={vi.fn()} />);

    typeQuery('10 Down');
    fireEvent.click(await screen.findByRole('button', { name: '10 Downing St, London' }));
    await waitFor(() => expect(resolveQuery).toHaveBeenCalledTimes(1));
    typeQuery('11 Down');
    await waitFor(() => expect(suggestionsQuery).toHaveBeenCalledTimes(2));

    const firstToken = suggestionsQuery.mock.calls[0][0].query.sessionToken;
    expect(firstToken).toMatch(/^[0-9a-f]{32}$/);
    expect(resolveQuery.mock.calls[0][0].query).toEqual({ suggestionId: 'place-1', sessionToken: firstToken });
    expect(suggestionsQuery.mock.calls[1][0].query.sessionToken).not.toBe(firstToken);
  });

  it('drops a suggestion list that arrives after a newer search', async () => {
    const first = deferred<ApiResponse>();
    const second = deferred<ApiResponse>();
    suggestionsQuery.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<AddressAutocomplete onResolved={vi.fn()} />);

    typeQuery('10 Down');
    typeQuery('11 Down');
    await second.resolve({ status: 200, body: [{ id: 'place-11', label: '11 Downing St, London' }] });
    await first.resolve({ status: 200, body: [{ id: 'place-10', label: '10 Downing St, London' }] });

    expect(screen.getByRole('button', { name: '11 Downing St, London' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '10 Downing St, London' })).not.toBeInTheDocument();
  });

  it('ignores a resolve that settles after a newer pick', async () => {
    suggestionsQuery.mockResolvedValue({
      status: 200,
      body: [
        { id: 'place-10', label: '10 Downing St, London' },
        { id: 'place-11', label: '11 Downing St, London' },
      ],
    });
    const first = deferred<ApiResponse>();
    const second = deferred<ApiResponse>();
    resolveQuery.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const onResolved = vi.fn();
    render(<AddressAutocomplete onResolved={onResolved} />);

    typeQuery('10 Down');
    fireEvent.click(await screen.findByRole('button', { name: '10 Downing St, London' }));
    typeQuery('11 Down');
    fireEvent.click(await screen.findByRole('button', { name: '11 Downing St, London' }));
    await second.resolve({ status: 200, body: { addressLineOne: '11 Downing Street', timezone: 'Europe/London' } });
    await first.resolve({ status: 200, body: { addressLineOne: '10 Downing Street', timezone: 'Europe/London' } });

    expect(onResolved.mock.calls.map(([address]) => address)).toEqual([
      { timezone: BROWSER_TIMEZONE },
      { timezone: BROWSER_TIMEZONE },
      { addressLineOne: '11 Downing Street', timezone: 'Europe/London' },
    ]);
  });

  it('drops the resolve of a pick when the user types again before it settles', async () => {
    suggestionsQuery.mockResolvedValue({ status: 200, body: [{ id: 'place-10', label: '10 Downing St, London' }] });
    const pending = deferred<ApiResponse>();
    resolveQuery.mockReturnValueOnce(pending.promise);
    const onResolved = vi.fn();
    render(<AddressAutocomplete onResolved={onResolved} />);

    typeQuery('10 Down');
    fireEvent.click(await screen.findByRole('button', { name: '10 Downing St, London' }));
    typeQuery('11 Down');
    await pending.resolve({ status: 200, body: { addressLineOne: '10 Downing Street', timezone: 'Europe/London' } });

    expect(onResolved.mock.calls.map(([address]) => address)).toEqual([{ timezone: BROWSER_TIMEZONE }]);
  });

  it('keeps the newer suggestions and shows no error when an older search fails after them', async () => {
    const first = deferred<ApiResponse>();
    const second = deferred<ApiResponse>();
    suggestionsQuery.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<AddressAutocomplete onResolved={vi.fn()} />);

    typeQuery('10 Down');
    typeQuery('11 Down');
    await second.resolve({ status: 200, body: [{ id: 'place-11', label: '11 Downing St, London' }] });
    await first.reject(new Error('network down'));

    expect(screen.getByRole('button', { name: '11 Downing St, London' })).toBeInTheDocument();
    expect(screen.queryByText('network down')).not.toBeInTheDocument();
  });

  it('shows no error when the resolve of an older pick fails after a newer pick', async () => {
    suggestionsQuery.mockResolvedValue({
      status: 200,
      body: [
        { id: 'place-10', label: '10 Downing St, London' },
        { id: 'place-11', label: '11 Downing St, London' },
      ],
    });
    const first = deferred<ApiResponse>();
    const second = deferred<ApiResponse>();
    resolveQuery.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<AddressAutocomplete onResolved={vi.fn()} />);

    typeQuery('10 Down');
    fireEvent.click(await screen.findByRole('button', { name: '10 Downing St, London' }));
    typeQuery('11 Down');
    fireEvent.click(await screen.findByRole('button', { name: '11 Downing St, London' }));
    await second.resolve({ status: 200, body: { addressLineOne: '11 Downing Street', timezone: 'Europe/London' } });
    await first.reject(new Error('network down'));

    expect(screen.queryByText('network down')).not.toBeInTheDocument();
  });

  it.each(RESOLVE_FAILURES)(
    'shows the lookup error when a two-step pick fails with $failure',
    async ({ settle, message }) => {
      suggestionsQuery.mockResolvedValue({ status: 200, body: [{ id: 'place-10', label: '10 Downing St, London' }] });
      const pending = deferred<ApiResponse>();
      resolveQuery.mockReturnValueOnce(pending.promise);
      const onResolved = vi.fn();
      render(<AddressAutocomplete onResolved={onResolved} />);

      typeQuery('10 Down');
      fireEvent.click(await screen.findByRole('button', { name: '10 Downing St, London' }));
      await settle(pending);

      expect(screen.getByText(message)).toBeInTheDocument();
      expect(onResolved.mock.calls.map(([address]) => address)).toEqual([{ timezone: BROWSER_TIMEZONE }]);
    },
  );

  it.each(RESOLVE_FAILURES)(
    'keeps the browser timezone and shows no error when a one-step pick fails with $failure',
    async ({ settle, message }) => {
      suggestionsQuery.mockResolvedValue({
        status: 200,
        body: [{ id: '1 Main St, Springfield', label: '1 Main St, Springfield', address: { city: 'Springfield' } }],
      });
      const pending = deferred<ApiResponse>();
      resolveQuery.mockReturnValueOnce(pending.promise);
      const onResolved = vi.fn();
      render(<AddressAutocomplete onResolved={onResolved} />);

      typeQuery('1 Main');
      fireEvent.click(await screen.findByRole('button', { name: '1 Main St, Springfield' }));
      await settle(pending);

      expect(screen.queryByText(message)).not.toBeInTheDocument();
      expect(onResolved.mock.calls.map(([address]) => address)).toEqual([
        { timezone: BROWSER_TIMEZONE },
        { city: 'Springfield' },
      ]);
    },
  );
});
