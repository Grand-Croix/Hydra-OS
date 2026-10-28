import { SummaryRow } from '@repo/ui/components/detail-section';
import { asnLabel } from '@repo/utils';
import { createFileRoute } from '@tanstack/react-router';
import { entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { SummaryChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';

const AsnIcon = entityIcon('asn');

export const Route = createFileRoute('/_app/ipam/asns/$asnId/')({
  component: AsnOverview,
});

function AsnOverview() {
  const { asnId } = Route.useParams();
  const { data } = tsr.getAsn.useQuery({
    queryKey: ['asn', asnId],
    queryData: { params: { id: asnId } },
  });
  if (data?.status !== 200) return null;
  const asn = data.body;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FactCard icon={AsnIcon} title="ASN" description="The number in both notations and who owns it.">
        <SummaryRow label="ASN">
          <span className="font-mono">{asnLabel(asn.asn)}</span>
        </SummaryRow>
        <SummaryRow label="Asdot">{asn.asdot && <span className="font-mono">{asn.asdot}</span>}</SummaryRow>
        <SummaryRow label="Description">{asn.description}</SummaryRow>
        <SummaryRow label="Organization">
          <SummaryChip kind="organization" summary={asn.organization} empty={null} />
        </SummaryRow>
        <SummaryRow label="Sessions">{asn.sessionCount}</SummaryRow>
      </FactCard>
    </div>
  );
}
