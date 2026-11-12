import { Fingerprint } from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './card';
import { ClickToCopyString } from './click-to-copy-string';
import { SummaryRow } from './detail-section';

export interface MetadataFactsProps {
  id: string;
  /** Foreign-key ids the page owns but does not render as chips (yet). */
  related?: { label: string; id: string | null }[];
  createdAt: string | Date;
  updatedAt: string | Date | null;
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

/** Metadata tab body: ids and timestamps; the only place a detail page shows a UUID. */
export function MetadataFacts({ id, related = [], createdAt, updatedAt, deletedAt }: MetadataFactsProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Fingerprint className="h-5 w-5" />
          Metadata
        </CardTitle>
        <CardDescription>Record identifiers and timestamps.</CardDescription>
      </CardHeader>
      <CardContent>
        <SummaryRow label="ID">
          <ClickToCopyString value={id} />
        </SummaryRow>
        {related.map(({ label, id: relatedId }) => (
          <SummaryRow key={label} label={label}>
            {relatedId ? <ClickToCopyString value={relatedId} /> : null}
          </SummaryRow>
        ))}
        <SummaryRow label="Created">{DATE_TIME.format(new Date(createdAt))}</SummaryRow>
        <SummaryRow label="Updated">{updatedAt ? DATE_TIME.format(new Date(updatedAt)) : null}</SummaryRow>
        {deletedAt === undefined ? null : (
          <SummaryRow label="Decommissioned">{deletedAt ? DATE_TIME.format(new Date(deletedAt)) : null}</SummaryRow>
        )}
      </CardContent>
    </Card>
  );
}
