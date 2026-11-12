import { PAGINATION_MAX_PAGE, PAGINATION_MAX_PAGE_SIZE, PaginationQuerySchema } from '@repo/api-client';

import type { PaginationMeta } from '@repo/api-client';
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { pageClampTarget, parseSearchFromLocation, usePageClamp } from '../use-pagination';

function meta(page: number, totalPages: number, totalItems = totalPages * 20): PaginationMeta {
  return { page, pageSize: 20, totalItems, totalPages };
}

describe('parseSearchFromLocation', () => {
  it('passes a page and page size the api accepts straight through', () => {
    expect(parseSearchFromLocation({ page: '3', pageSize: '50' }, 20)).toMatchObject({ page: 3, pageSize: 50 });
  });

  it('defaults both when the url carries neither', () => {
    expect(parseSearchFromLocation({}, 20)).toMatchObject({ page: 1, pageSize: 20 });
  });

  it.each(['-1', '0', '1.5', 'abc', '', '1000000001'])(
    'asks for page 1 instead of page %s, which the api answers with a 400',
    (page) => {
      expect(parseSearchFromLocation({ page }, 20).page).toBe(1);
    },
  );

  it.each(['0', '-5', '1.5', 'abc', '', '1000'])(
    'asks for the default page size instead of %s, which the api answers with a 400',
    (pageSize) => {
      expect(parseSearchFromLocation({ pageSize }, 20).pageSize).toBe(20);
    },
  );

  it('passes the largest page and page size the api accepts through', () => {
    expect(
      parseSearchFromLocation({ page: String(PAGINATION_MAX_PAGE), pageSize: String(PAGINATION_MAX_PAGE_SIZE) }, 20),
    ).toMatchObject({ page: PAGINATION_MAX_PAGE, pageSize: PAGINATION_MAX_PAGE_SIZE });
  });

  it.each([
    { page: '-1' },
    { page: '1.5' },
    { page: String(PAGINATION_MAX_PAGE + 1) },
    { pageSize: '0' },
    { pageSize: 'abc' },
    { pageSize: String(PAGINATION_MAX_PAGE_SIZE + 1) },
  ])('emits a query the api contract accepts for %o', (search) => {
    expect(PaginationQuerySchema.safeParse(parseSearchFromLocation(search, 20)).success).toBe(true);
  });
});

describe('pageClampTarget', () => {
  it('clamps a page past the last page back to the last page', () => {
    expect(pageClampTarget(meta(999, 1, 4), false)).toBe(1);
  });

  it('leaves a page inside the range alone', () => {
    expect(pageClampTarget(meta(2, 3), false)).toBeNull();
  });

  it('leaves the last page alone', () => {
    expect(pageClampTarget(meta(3, 3), false)).toBeNull();
  });

  it('does not clamp when there are no pages at all', () => {
    expect(pageClampTarget(meta(999, 0, 0), false)).toBeNull();
  });

  it('does not clamp while the query is loading', () => {
    expect(pageClampTarget(meta(999, 1, 4), true)).toBeNull();
  });

  it('does not clamp without a response', () => {
    expect(pageClampTarget(undefined, false)).toBeNull();
  });
});

describe('usePageClamp', () => {
  it('navigates to the last page when the url asks for one past it', () => {
    const setPage = vi.fn();
    renderHook(() => usePageClamp({ meta: meta(999, 1, 4), isPending: false, setPage }));
    expect(setPage).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('stays put on an in-range page', () => {
    const setPage = vi.fn();
    renderHook(() => usePageClamp({ meta: meta(2, 3), isPending: false, setPage }));
    expect(setPage).not.toHaveBeenCalled();
  });

  it('clamps once rather than on every render', () => {
    const setPage = vi.fn();
    const { rerender } = renderHook(
      (props: { meta: PaginationMeta }) => usePageClamp({ ...props, isPending: false, setPage }),
      { initialProps: { meta: meta(999, 1, 4) } },
    );
    rerender({ meta: meta(999, 1, 4) });
    expect(setPage).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('clamps only after the response arrives', () => {
    const setPage = vi.fn();
    const { rerender } = renderHook(
      (props: { meta: PaginationMeta | undefined; isPending: boolean }) => usePageClamp({ ...props, setPage }),
      { initialProps: { meta: undefined as PaginationMeta | undefined, isPending: true } },
    );
    expect(setPage).not.toHaveBeenCalled();
    rerender({ meta: meta(999, 1, 4), isPending: false });
    expect(setPage).toHaveBeenCalledExactlyOnceWith(1);
  });
});
