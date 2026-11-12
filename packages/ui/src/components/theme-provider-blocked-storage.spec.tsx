import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadPreferences, ThemeProvider } from './theme-provider';
import { ThemeSettingsPanel } from './theme-settings-panel';

const html = document.documentElement;
const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function blockStorageMethods() {
  const blocked = () => {
    throw new Error('localStorage blocked');
  };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
}

function blockStorageAccess() {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new DOMException('Access is denied for this document', 'SecurityError');
    },
  });
}

function renderPanel() {
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() =>
    root.render(
      <ThemeProvider defaultStyle="retro" defaultColor="violet" defaultMode="dark">
        <ThemeSettingsPanel />
      </ThemeProvider>,
    ),
  );
  return { host, root };
}

afterEach(() => {
  vi.restoreAllMocks();
  if (originalDescriptor) Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
  for (const attr of ['data-style', 'data-color', 'data-mode']) html.removeAttribute(attr);
});

describe.each([
  ['Storage methods throw', blockStorageMethods],
  ['localStorage access throws', blockStorageAccess],
])('ThemeProvider when %s', (_label, block) => {
  it('loads the defaults', () => {
    block();
    expect(loadPreferences({ style: 'modern', color: 'blue', mode: 'light' })).toEqual({
      style: 'modern',
      color: 'blue',
      mode: 'light',
    });
  });

  it('renders its children with the defaults and applies a choice for the session', () => {
    block();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const { host, root } = renderPanel();

    expect(host.querySelector('[role="group"][aria-label="Mode"]')).not.toBeNull();
    expect(html.getAttribute('data-mode')).toBe('dark');

    act(() => host.querySelector('[role="group"][aria-label="Mode"]')!.querySelectorAll('button')[0].click());
    expect(html.getAttribute('data-mode')).toBe('light');

    act(() => root.render(null));
  });
});
