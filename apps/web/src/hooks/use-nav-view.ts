import type { NavView } from '@hydrahost/plugin-sdk';
import { useCallback, useState } from 'react';

export const NAV_VIEW_STORAGE_KEY = 'web:nav-view';

function readStoredView(): NavView {
  try {
    return window.localStorage.getItem(NAV_VIEW_STORAGE_KEY) === 'operator' ? 'operator' : 'tenant';
  } catch {
    return 'tenant';
  }
}

/** `available` is false when the member has no operator view; a stored operator choice is then ignored, not erased. While `pending`, availability is unknown and the stored choice is kept. */
export function useNavView(available: boolean, pending = false): { view: NavView; setView(view: NavView): void } {
  const [stored, setStored] = useState<NavView>(readStoredView);

  const setView = useCallback((next: NavView) => {
    setStored(next);
    try {
      window.localStorage.setItem(NAV_VIEW_STORAGE_KEY, next);
    } catch (error) {
      console.info(`Failed to persist ${NAV_VIEW_STORAGE_KEY}`, error);
    }
  }, []);

  return { view: available || pending ? stored : 'tenant', setView };
}
