import { useLocation, useNavigate } from '@tanstack/react-router';

import { neighbourId } from './panel-step';
import type { NavigateWithSearch } from './router-types';

/** The `?panel=<id>` row side panel, for tables that are not driven by `useServerTable`. */
export function useUrlPanel() {
  const navigateWithSearch = useNavigate() as NavigateWithSearch;
  const search: Record<string, unknown> = useLocation().search;
  const panelId = typeof search.panel === 'string' ? search.panel : undefined;

  const openPanel = (id: string | undefined) => {
    void navigateWithSearch({ search: (prev) => ({ ...prev, panel: id }), replace: true });
  };

  return {
    panelId,
    openPanel,
    closePanel: () => openPanel(undefined),
    stepPanel: (rows: { id: string }[], delta: 1 | -1) => {
      const next = neighbourId(rows, panelId, delta);
      if (next) openPanel(next);
    },
  };
}
