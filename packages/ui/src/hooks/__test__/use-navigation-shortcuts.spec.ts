import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

import { navigationShortcuts, useNavigationShortcuts } from '../use-navigation-shortcuts';

function pressChord(key: string) {
  // jsdom reports a non-mac platform, so the hook reads Ctrl; Shift uppercases letters.
  window.dispatchEvent(new KeyboardEvent('keydown', { key: key.toUpperCase(), ctrlKey: true, shiftKey: true }));
}

describe('navigationShortcuts', () => {
  it('gives every entry its own key and badge', () => {
    const entries = Object.values(navigationShortcuts);
    expect(new Set(entries.map((s) => s.key.toLowerCase())).size).toBe(entries.length);
    expect(new Set(entries.map((s) => s.display)).size).toBe(entries.length);
  });
});

describe('useNavigationShortcuts', () => {
  beforeEach(() => navigate.mockReset());

  it.each(['dcim.monitoring', 'org.members'])('navigates the %s chord to its own route', (id) => {
    const shortcut = navigationShortcuts[id];
    const { unmount } = renderHook(() => useNavigationShortcuts());
    pressChord(shortcut.key);
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: shortcut.route });
    unmount();
  });

  it('sends the zone controller chord to the live path, not the retired /dcim/bridges redirect', () => {
    const shortcut = navigationShortcuts['dcim.bridges'];
    const { unmount } = renderHook(() => useNavigationShortcuts());
    pressChord(shortcut.key);
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: '/dcim/zctrls' });
    unmount();
  });

  it('keeps no shortcut on a retired /bridges path', () => {
    expect(Object.values(navigationShortcuts).filter((s) => /^\/dcim\/bridges(\/|$)/.test(s.route))).toEqual([]);
  });
});
