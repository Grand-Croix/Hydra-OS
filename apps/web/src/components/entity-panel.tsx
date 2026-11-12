import type { useUrlPanel } from '@repo/domain-ui/hooks/use-url-panel';
import { createEntityPanel } from '@repo/ui/components/entity-panel';
import { useRef } from 'react';

import type { EntityKind } from './entity-chip';
import { panelRegistry } from './entity-panel-registry';

export const EntityPanel = createEntityPanel(panelRegistry);

export function hasPanel(kind: EntityKind) {
  return Boolean(panelRegistry[kind]);
}

/**
 * `EntityPanel` for a `?panel=` id that only resolves against these rows: rows of mixed kinds (devices
 * of several roles), or one of several tables on a page sharing the same URL param.
 */
export function RowEntityPanel({
  rows,
  panel,
}: {
  rows: { id: string; kind: EntityKind }[];
  panel: ReturnType<typeof useUrlPanel>;
}) {
  const openable = rows.filter((row) => hasPanel(row.kind));
  const kind = openable.find((row) => row.id === panel.panelId)?.kind;
  // Keeps the sheet mounted on its kind while it slides out after the id clears.
  const lastKind = useRef(kind);
  if (kind) lastKind.current = kind;
  if (!lastKind.current) return null;

  return (
    <EntityPanel
      kind={lastKind.current}
      id={kind ? panel.panelId : undefined}
      onClose={panel.closePanel}
      onStep={(delta) => panel.stepPanel(openable, delta)}
    />
  );
}
