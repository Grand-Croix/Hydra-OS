import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { ipRangeUtilization } from '@repo/utils';
import { createFileRoute } from '@tanstack/react-router';
import { Network } from 'lucide-react';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { SummaryChip } from '~/components/summary-chips';
import { IpamStatusBadge } from '~/components/vlans/vlan-cells';
import { tsr } from '~/lib/api';

const IpRangeIcon = entityIcon('ipRange');

export const Route = createFileRoute('/_app/ipam/ip-ranges/$ipRangeId/')({
  component: IpRangeOverview,
});

function IpRangeOverview() {
  const { ipRangeId } = Route.useParams();
  const { data } = tsr.getIpRange.useQuery({
    queryKey: ['ip-range', ipRangeId],
    queryData: { params: { id: ipRangeId } },
  });
  if (data?.status !== 200) return null;
  const ipRange = data.body;

  return (
    <FactGrid>
      <FactCard icon={IpRangeIcon} title="IP range" description="Bounds, size and how much of it is in use.">
        <SummaryRow label="Start">
          <span className="font-mono">{ipRange.start}</span>
        </SummaryRow>
        <SummaryRow label="End">
          <span className="font-mono">{ipRange.end}</span>
        </SummaryRow>
        <SummaryRow label="Size">{ipRange.size}</SummaryRow>
        <SummaryRow label="Utilization">{ipRangeUtilization(ipRange)}</SummaryRow>
        <SummaryRow label="Status">
          <IpamStatusBadge status={ipRange.status} />
        </SummaryRow>
        <SummaryRow label="Purpose">{ipRange.purpose}</SummaryRow>
      </FactCard>
      <FactCard icon={Network} title="Placement" description="Prefix the range is carved from and where it applies.">
        <SummaryRow label="Prefix">
          <EntityChip kind="prefix" id={ipRange.prefix.id} label={ipRange.prefix.prefix} />
        </SummaryRow>
        <SummaryRow label="VRF">
          <SummaryChip kind="vrf" summary={ipRange.vrf} empty={null} />
        </SummaryRow>
        <SummaryRow label="Zone">
          <SummaryChip kind="zone" summary={ipRange.zone} empty={null} />
        </SummaryRow>
        <SummaryRow label="Role">
          <SummaryChip kind="ipamRole" summary={ipRange.role} empty={null} />
        </SummaryRow>
      </FactCard>
    </FactGrid>
  );
}
