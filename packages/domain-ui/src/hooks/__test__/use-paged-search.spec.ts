import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  mergeWithSelected,
  SEARCH_DEBOUNCE_MS,
  useDebouncedSearch,
  usePagedSearchOptions,
  type SearchOption,
} from '../use-paged-search';

interface Prefix {
  id: string;
  prefix: string;
}

const toOption = (prefix: Prefix): SearchOption => ({ label: prefix.prefix, value: prefix.id });

const PAGE: Prefix[] = [{ id: 'p-1', prefix: '10.0.0.0/24' }];

interface PickerProps {
  resetKey?: string;
  listed?: Prefix[];
  isFetching?: boolean;
  selected?: Prefix;
  selectedId?: string;
}

function renderPicker(initialProps: PickerProps) {
  return renderHook(
    ({ resetKey, listed = PAGE, isFetching = false, selected, selectedId }: PickerProps) => {
      const search = useDebouncedSearch(resetKey);
      const picker = usePagedSearchOptions({
        search,
        listed,
        isFetching,
        selected,
        selectedId,
        toOption,
        noun: 'prefixes',
      });
      return { ...picker, debouncedSearch: search.debouncedSearch };
    },
    { initialProps },
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('usePagedSearchOptions', () => {
  it('debounces the search and shows Loading while it is pending', () => {
    const { result } = renderPicker({});
    expect(result.current.debouncedSearch).toBe('');

    act(() => result.current.setSearchValue('10.20.'));
    expect(result.current.emptyMessage).toBe('Loading…');
    expect(result.current.debouncedSearch).toBe('');

    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1));
    expect(result.current.debouncedSearch).toBe('');

    act(() => vi.advanceTimersByTime(1));
    expect(result.current.debouncedSearch).toBe('10.20.');
    expect(result.current.emptyMessage).toBe('No prefixes match');
  });

  it('restarts the debounce on every keystroke', () => {
    const { result } = renderPicker({});
    act(() => result.current.setSearchValue('10.'));
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1));
    act(() => result.current.setSearchValue('10.2'));
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1));
    expect(result.current.debouncedSearch).toBe('');

    act(() => vi.advanceTimersByTime(1));
    expect(result.current.debouncedSearch).toBe('10.2');
  });

  it('shows Loading while the list is fetching', () => {
    const { result } = renderPicker({ listed: [], isFetching: true });
    expect(result.current.emptyMessage).toBe('Loading…');
  });

  it('pins a selected item that is not in the current page', () => {
    const { result } = renderPicker({ selected: { id: 'p-999', prefix: '10.9.0.0/16' }, selectedId: 'p-999' });
    expect(result.current.options).toEqual([
      { label: '10.9.0.0/16', value: 'p-999' },
      { label: '10.0.0.0/24', value: 'p-1' },
    ]);
  });

  it('does not duplicate a selected item already in the page', () => {
    const { result } = renderPicker({ selected: { id: 'p-1', prefix: '10.0.0.0/24' }, selectedId: 'p-1' });
    expect(result.current.options).toEqual([{ label: '10.0.0.0/24', value: 'p-1' }]);
  });

  it('ignores a stale selected lookup for a different selection', () => {
    const { result } = renderPicker({ selected: { id: 'p-old', prefix: '10.8.0.0/16' }, selectedId: 'p-new' });
    expect(result.current.options).toEqual([{ label: '10.0.0.0/24', value: 'p-1' }]);
  });

  it('ignores a selected lookup once the selection is cleared', () => {
    const { result } = renderPicker({ selected: { id: 'p-999', prefix: '10.9.0.0/16' }, selectedId: undefined });
    expect(result.current.options).toEqual([{ label: '10.0.0.0/24', value: 'p-1' }]);
  });

  it('lists nothing before the list has loaded', () => {
    const { result } = renderHook(() =>
      usePagedSearchOptions<Prefix>({
        search: { searchValue: '', setSearchValue: vi.fn(), debouncedSearch: '', isDebouncing: false },
        listed: undefined,
        isFetching: false,
        selected: undefined,
        selectedId: undefined,
        toOption,
        noun: 'prefixes',
      }),
    );
    expect(result.current.options).toEqual([]);
    expect(result.current.emptyMessage).toBe('No prefixes match');
  });

  it('resets the search when the reset key changes', () => {
    const { result, rerender } = renderPicker({ resetKey: 'org-a' });
    act(() => result.current.setSearchValue('10.20.'));
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS));
    expect(result.current.debouncedSearch).toBe('10.20.');

    rerender({ resetKey: 'org-b' });
    expect(result.current.searchValue).toBe('');
    expect(result.current.debouncedSearch).toBe('');
    expect(result.current.emptyMessage).toBe('No prefixes match');
  });
});

describe('mergeWithSelected', () => {
  it('dedupes by id, keeping the first occurrence', () => {
    const merged = mergeWithSelected(
      [
        { id: 'a', prefix: '10.0.0.0/24' },
        { id: 'b', prefix: '10.1.0.0/24' },
        { id: 'a', prefix: '10.0.0.0/24' },
      ],
      { id: 'c', prefix: '10.2.0.0/24' },
    );
    expect(merged.map((item) => item.id)).toEqual(['c', 'a', 'b']);
  });
});
