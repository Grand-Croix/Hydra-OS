import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { useStoredUrls } from '../use-stored-urls';

const KEY = 'test:urls';

beforeEach(() => {
  window.localStorage.clear();
});

describe('useStoredUrls', () => {
  it('starts from the stored list, dropping non-string entries', () => {
    window.localStorage.setItem(KEY, JSON.stringify(['/a', 1, null, '/b']));

    const { result } = renderHook(() => useStoredUrls(KEY));

    expect(result.current[0]).toEqual(['/a', '/b']);
  });

  it('starts empty when the stored value is missing or malformed', () => {
    window.localStorage.setItem(KEY, '{not json');

    const { result } = renderHook(() => useStoredUrls(KEY));

    expect(result.current[0]).toEqual([]);
  });

  it('persists updates but not the initial read', () => {
    const { result } = renderHook(() => useStoredUrls(KEY));

    expect(window.localStorage.getItem(KEY)).toBeNull();

    act(() => result.current[1](['/a']));

    expect(window.localStorage.getItem(KEY)).toBe(JSON.stringify(['/a']));
  });

  it('reloads when another tab writes the same key', () => {
    const { result } = renderHook(() => useStoredUrls(KEY));

    window.localStorage.setItem(KEY, JSON.stringify(['/from-other-tab']));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
    });

    expect(result.current[0]).toEqual(['/from-other-tab']);
  });

  it('ignores storage events for other keys', () => {
    const { result } = renderHook(() => useStoredUrls(KEY));

    window.localStorage.setItem('other', JSON.stringify(['/x']));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'other' }));
    });

    expect(result.current[0]).toEqual([]);
  });
});
