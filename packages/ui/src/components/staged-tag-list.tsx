import * as React from 'react';

import { Button } from './button';
import { Combobox } from './combobox';
import { TagChipButton, type TagChipButtonState } from './tag-chip';

export interface StagedTag {
  id: string;
  name: string;
  color?: string | null;
}

export interface StagedTagListProps {
  assigned: StagedTag[];
  available: StagedTag[];
  /** Persists the full set; a rejected promise keeps the staged edits so the user can adjust. */
  onSave: (tagIds: string[]) => Promise<unknown>;
  /** Pre-staged selection, for stories and tests; the live selection starts at `assigned`. */
  defaultSelectedIds?: string[];
}

/** Staged tag editor: chips toggle in local state, Save writes the whole set, Cancel discards. */
export function StagedTagList({ assigned, available, onSave, defaultSelectedIds }: StagedTagListProps) {
  // null = nothing staged; the selection then mirrors what the server has.
  const [staged, setStaged] = React.useState<string[] | null>(defaultSelectedIds ?? null);
  const [saving, setSaving] = React.useState(false);

  const assignedIds = new Set(assigned.map((tag) => tag.id));
  const selectedIds = staged ?? [...assignedIds];
  const selected = new Set(selectedIds);
  const dirty = assigned.some((tag) => !selected.has(tag.id)) || selectedIds.some((id) => !assignedIds.has(id));

  const shown = [...assigned, ...available.filter((tag) => selected.has(tag.id) && !assignedIds.has(tag.id))].sort(
    (a, b) => a.name.localeCompare(b.name),
  );
  const stateOf = (tag: StagedTag): TagChipButtonState =>
    !selected.has(tag.id) ? 'removed' : assignedIds.has(tag.id) ? 'assigned' : 'added';
  const options = available.filter((tag) => !selected.has(tag.id)).map((tag) => ({ value: tag.id, label: tag.name }));

  // Back to null once the selection equals the server set, so a later refetch is not masked by stale staging.
  const toggle = (id: string) => {
    const next = selected.has(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id];
    const unchanged = next.length === assigned.length && next.every((x) => assignedIds.has(x));
    setStaged(unchanged ? null : next);
  };
  const save = async () => {
    setSaving(true);
    try {
      await onSave(selectedIds);
      setStaged(null);
    } catch {
      // The caller's mutation already reported the error; the staged edits stay for a retry.
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1">
      {shown.map((tag) => (
        <TagChipButton
          key={tag.id}
          name={tag.name}
          color={tag.color}
          state={stateOf(tag)}
          onClick={() => toggle(tag.id)}
          disabled={saving}
        />
      ))}
      {options.length > 0 && (
        <Combobox
          options={options}
          value={undefined}
          setValue={toggle}
          placeholder="+ Add tag"
          searchPlaceholder="Search tags..."
          emptyMessage="No tags left to add"
          triggerClassName="h-6 w-auto px-2 text-xs"
          contentClassName="w-56"
          disabled={saving}
          hideIcon
        />
      )}
      {dirty && (
        <div className="flex gap-1">
          <Button size="sm" className="h-6 px-2 text-xs" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => setStaged(null)}
            disabled={saving}
          >
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}
