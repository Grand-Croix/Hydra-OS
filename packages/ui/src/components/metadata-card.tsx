import { ChevronDown, Fingerprint } from 'lucide-react';

import { Card, CardContent, CardTitle } from './card';
import { ClickToCopyString } from './click-to-copy-string';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible';
import { SummaryRow } from './detail-section';

export interface MetadataCardProps {
  id: string;
  /** Foreign-key ids the page owns but does not render as chips (yet). */
  related?: { label: string; id: string | null }[];
  createdAt: string | Date;
  updatedAt: string | Date;
  /** Pass for soft-deletable records; renders a Decommissioned row (em dash while live). */
  deletedAt?: string | Date | null;
}

const DATE_TIME = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export function MetadataRows({ id, related = [], createdAt, updatedAt, deletedAt }: MetadataCardProps) {
  return (
    <>
      <SummaryRow label="ID">
        <ClickToCopyString value={id} />
      </SummaryRow>
      {related.map(({ label, id: relatedId }) => (
        <SummaryRow key={label} label={label}>
          {relatedId ? <ClickToCopyString value={relatedId} /> : null}
        </SummaryRow>
      ))}
      <SummaryRow label="Created">{DATE_TIME.format(new Date(createdAt))}</SummaryRow>
      <SummaryRow label="Updated">{DATE_TIME.format(new Date(updatedAt))}</SummaryRow>
      {deletedAt === undefined ? null : (
        <SummaryRow label="Decommissioned">{deletedAt ? DATE_TIME.format(new Date(deletedAt)) : null}</SummaryRow>
      )}
    </>
  );
}

/** Collapsed card of ids and timestamps; the only place a detail page shows a UUID. */
export function MetadataCard(props: MetadataCardProps) {
  return (
    <Card className="py-0">
      <Collapsible>
        <CollapsibleTrigger className="group flex w-full items-center justify-between px-4 py-4 text-left">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Fingerprint className="h-4 w-4" />
            Metadata
          </CardTitle>
          <ChevronDown className="text-text-muted h-4 w-4 transition-transform duration-200 group-aria-expanded:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <CardContent className="pb-4">
            <MetadataRows {...props} />
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
