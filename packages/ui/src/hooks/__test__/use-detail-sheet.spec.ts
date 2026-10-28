import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useDetailSheet } from '../use-detail-sheet';

type SearchUpdater = (prev: Record<string, unknown>) => Record<string, unknown>;

const navigateSpy = vi.fn<(opts: { to: string; search: SearchUpdater }) => void>();

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateSpy,
}));

const options = { to: '/dcim/servers', searchKey: 'deviceId' };

beforeEach(() => {
  vi.useFakeTimers();
  navigateSpy.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useDetailSheet', () => {
  it('opens on mount', () => {
    const { result } = renderHook(() => useDetailSheet(options));

    expect(result.current.open).toBe(true);
  });

  it('closes immediately and navigates back without the search key once the animation ends', () => {
    const { result } = renderHook(() => useDetailSheet(options));

    act(() => result.current.closeSheet());

    expect(result.current.open).toBe(false);
    expect(navigateSpy).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(300));

    expect(navigateSpy).toHaveBeenCalledOnce();
    const [{ to, search }] = navigateSpy.mock.calls[0];
    expect(to).toBe('/dcim/servers');
    expect(search({ deviceId: 'abc', page: 2 })).toEqual({ page: 2 });
  });

  it('navigates once when closeSheet is called twice within the animation window', () => {
    const { result } = renderHook(() => useDetailSheet(options));

    act(() => {
      result.current.closeSheet();
      result.current.closeSheet();
    });
    act(() => vi.advanceTimersByTime(300));

    expect(navigateSpy).toHaveBeenCalledOnce();
  });

  it('does not navigate when unmounted before the animation ends', () => {
    const { result, unmount } = renderHook(() => useDetailSheet(options));

    act(() => result.current.closeSheet());
    unmount();
    act(() => vi.advanceTimersByTime(300));

    expect(navigateSpy).not.toHaveBeenCalled();
  });
});
