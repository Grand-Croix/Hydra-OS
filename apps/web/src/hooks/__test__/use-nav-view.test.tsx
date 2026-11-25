import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNavView } from '../use-nav-view';

describe('useNavView', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts in the tenant view', () => {
    const { result } = renderHook(() => useNavView(true));

    expect(result.current.view).toBe('tenant');
  });

  it('stores the operator view and reads it back', () => {
    const first = renderHook(() => useNavView(true));
    act(() => first.result.current.setView('operator'));

    expect(first.result.current.view).toBe('operator');
    expect(window.localStorage.getItem('web:nav-view')).toBe('operator');

    const second = renderHook(() => useNavView(true));
    expect(second.result.current.view).toBe('operator');
  });

  it('returns the tenant view when the switch is not available, with operator stored', () => {
    window.localStorage.setItem('web:nav-view', 'operator');

    const { result } = renderHook(() => useNavView(false));

    expect(result.current.view).toBe('tenant');
  });

  it('keeps a stored operator view while availability is pending', () => {
    window.localStorage.setItem('web:nav-view', 'operator');

    const { result } = renderHook(() => useNavView(false, true));

    expect(result.current.view).toBe('operator');
  });

  it('returns the tenant view when availability settles as not available, with operator stored', () => {
    window.localStorage.setItem('web:nav-view', 'operator');

    const { result, rerender } = renderHook(
      ({ available, pending }) => useNavView(available, pending),
      { initialProps: { available: false, pending: true } },
    );
    expect(result.current.view).toBe('operator');

    rerender({ available: false, pending: false });

    expect(result.current.view).toBe('tenant');
  });

  it('returns the tenant view while pending when nothing is stored', () => {
    const { result } = renderHook(() => useNavView(false, true));

    expect(result.current.view).toBe('tenant');
  });

  it('survives a storage that throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    const { result } = renderHook(() => useNavView(true));
    expect(result.current.view).toBe('tenant');

    act(() => result.current.setView('operator'));
    expect(result.current.view).toBe('operator');
  });
});
