import type { IpamChangelogEntry } from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { EntityPanelHeader, EntityPanelSheet } from '@repo/ui/components/entity-panel';
import { SheetFooter } from '@repo/ui/components/sheet';
import { cn } from '@repo/ui/utils';
import { formatShortDateTime } from '@repo/utils';
import type { ColumnDef } from '@tanstack/react-table';
import { History, ListChecks } from 'lucide-react';
import { useState } from 'react';
import type { usePagination } from '../hooks/use-pagination';
import { RelatedCard } from './related-card';

type Action = IpamChangelogEntry['action'];

const ACTION_LABEL: Record<Action, string> = { create: 'Created', update: 'Updated', delete: 'Deleted' };
const ACTION_VARIANT: Record<Action, 'success' | 'info' | 'destructive'> = {
  create: 'success',
  update: 'info',
  delete: 'destructive',
};
const MAX_FIELD_CHIPS = 4;

function ActionBadge({ action }: { action: Action }) {
  return <Badge variant={ACTION_VARIANT[action]}>{ACTION_LABEL[action]}</Badge>;
}

function actorLabel(entry: IpamChangelogEntry) {
  if (entry.actor) return entry.actor.name;
  return entry.actorType === 'DEVICE' ? 'Device' : 'System';
}

function formatValue(value: unknown) {
  if (value === null || value === undefined || value === '') return '—';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function ChangedFields({ changes }: { changes: IpamChangelogEntry['changes'] }) {
  const fields = Object.keys(changes);
  if (fields.length === 0) return <span className="text-text-muted">—</span>;
  const hidden = fields.length - MAX_FIELD_CHIPS;
  return (
    <div className="flex flex-wrap gap-1">
      {fields.slice(0, MAX_FIELD_CHIPS).map((field) => (
        <Badge key={field} variant="outline" className="font-mono text-xs normal-case">
          {field}
        </Badge>
      ))}
      {hidden > 0 && (
        <Badge variant="outline" title={fields.slice(MAX_FIELD_CHIPS).join(', ')}>
          +{hidden}
        </Badge>
      )}
    </div>
  );
}

const columns: ColumnDef<IpamChangelogEntry>[] = [
  {
    id: 'time',
    header: 'Time',
    size: 170,
    cell: ({ row }) => <span className="text-text-muted text-sm">{formatShortDateTime(row.original.createdAt)}</span>,
  },
  { id: 'actor', header: 'Actor', size: 200, cell: ({ row }) => actorLabel(row.original) },
  { id: 'action', header: 'Action', size: 110, cell: ({ row }) => <ActionBadge action={row.original.action} /> },
  {
    id: 'changes',
    header: 'Changed fields',
    cell: ({ row }) => <ChangedFields changes={row.original.changes} />,
  },
];

function ChangeDiff({ entry }: { entry: IpamChangelogEntry }) {
  const changes = Object.entries(entry.changes);
  if (changes.length === 0) return <p className="text-text-muted py-1.5 text-sm">No field changed.</p>;
  return (
    <div className="divide-border-dim divide-y text-sm">
      <div className="text-text-muted grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1.5fr)] gap-3 py-1.5 text-xs uppercase">
        <span>Field</span>
        <span>Before</span>
        <span>After</span>
      </div>
      {changes.map(([field, { before, after }]) => (
        <div key={field} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1.5fr)] gap-3 py-1.5">
          <span className="truncate font-mono text-xs" title={field}>
            {field}
          </span>
          <span className={cn('font-mono text-xs break-all', before != null && 'text-status-offline line-through')}>
            {formatValue(before)}
          </span>
          <span className={cn('font-mono text-xs break-all', after != null && 'text-status-online')}>
            {formatValue(after)}
          </span>
        </div>
      ))}
    </div>
  );
}

interface ChangelogCardProps<T extends IpamChangelogEntry> {
  /** What changed, in the card description: "Every change to this prefix, newest first." */
  subject: string;
  rows: T[];
  meta: { page: number; pageSize: number; totalItems: number; totalPages: number } | undefined;
  isPending: boolean;
  pagination: ReturnType<typeof usePagination>;
}

/** A record's changelog: one row per create, update or delete; a row opens the field-by-field diff. */
export function ChangelogCard<T extends IpamChangelogEntry>({
  subject,
  rows,
  meta,
  isPending,
  pagination,
}: ChangelogCardProps<T>) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const index = rows.findIndex((row) => row.id === selectedId);
  const selected = index === -1 ? null : rows[index];

  return (
    <>
      <RelatedCard
        icon={History}
        title="Changelog"
        description={`Every change to this ${subject}, newest first.`}
        emptyMessage={`No changes recorded for this ${subject}`}
        columns={columns}
        rows={rows}
        meta={meta}
        isPending={isPending}
        pagination={pagination}
        onRowClick={(row) => setSelectedId(row.id)}
      />
      <EntityPanelSheet
        open={selected !== null}
        onOpenChange={(open) => !open && setSelectedId(null)}
        onStep={(delta) => setSelectedId(rows[index + delta]?.id ?? selectedId)}
      >
        {selected && (
          <>
            <EntityPanelHeader
              icon={History}
              title={formatShortDateTime(selected.createdAt)}
              status={<ActionBadge action={selected.action} />}
            />
            <div className="mt-6 space-y-5">
              <DetailSection icon={History} title="Change">
                <SummaryRow label="Time">{formatShortDateTime(selected.createdAt)}</SummaryRow>
                <SummaryRow label="Actor">{actorLabel(selected)}</SummaryRow>
                <SummaryRow label="Source">{selected.actorType}</SummaryRow>
                <SummaryRow label="Action">
                  <ActionBadge action={selected.action} />
                </SummaryRow>
              </DetailSection>
              <DetailSection icon={ListChecks} title="Changed fields">
                <ChangeDiff entry={selected} />
              </DetailSection>
            </div>
            <SheetFooter className="mt-6">
              <Button variant="outline" onClick={() => setSelectedId(null)}>
                Close
              </Button>
            </SheetFooter>
          </>
        )}
      </EntityPanelSheet>
    </>
  );
}
