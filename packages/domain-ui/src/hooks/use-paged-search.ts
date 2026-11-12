import { useEffect, useMemo, useState } from 'react';

export const SEARCH_DEBOUNCE_MS = 300;
export const PAGED_SEARCH_PAGE_SIZE = 100;

export interface SearchOption {
  label: string;
  value: string;
}

export interface DebouncedSearch {
  searchValue: string;
  setSearchValue: (value: string) => void;
  debouncedSearch: string;
  isDebouncing: boolean;
}

export interface PagedSearchSource<Item extends { id: string }> {
  search: DebouncedSearch;
  listed: Item[] | undefined;
  isFetching: boolean;
  selected: Item | undefined;
  selectedId: string | undefined;
  toOption: (item: Item) => SearchOption;
  noun: string;
}

export interface PagedSearchPicker {
  options: SearchOption[];
  searchValue: string;
  setSearchValue: (value: string) => void;
  emptyMessage: string;
}

export function useDebouncedSearch(resetKey?: string): DebouncedSearch {
  const [searchValue, setSearchValue] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    setSearchValue('');
    setDebouncedSearch('');
  }, [resetKey]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchValue), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchValue]);

  return { searchValue, setSearchValue, debouncedSearch, isDebouncing: searchValue !== debouncedSearch };
}

export function matchSelected<Item extends { id: string }>(
  fetched: Item | undefined,
  selectedId: string | undefined,
): Item | undefined {
  return fetched && selectedId && fetched.id === selectedId ? fetched : undefined;
}

export function mergeWithSelected<Item extends { id: string }>(listed: Item[], selected: Item | undefined): Item[] {
  const pinned = selected && !listed.some((item) => item.id === selected.id) ? [selected, ...listed] : listed;
  const seen = new Set<string>();
  return pinned.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export function pagedSearchEmptyMessage(noun: string, isFetching: boolean, isDebouncing: boolean): string {
  return isFetching || isDebouncing ? 'Loading…' : `No ${noun} match`;
}

export function usePagedSearchOptions<Item extends { id: string }>({
  search,
  listed,
  isFetching,
  selected,
  selectedId,
  toOption,
  noun,
}: PagedSearchSource<Item>): PagedSearchPicker {
  const options = useMemo(
    () => mergeWithSelected(listed ?? [], matchSelected(selected, selectedId)).map(toOption),
    [listed, selected, selectedId, toOption],
  );

  return {
    options,
    searchValue: search.searchValue,
    setSearchValue: search.setSearchValue,
    emptyMessage: pagedSearchEmptyMessage(noun, isFetching, search.isDebouncing),
  };
}
