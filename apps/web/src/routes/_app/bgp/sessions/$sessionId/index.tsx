import { BgpSessionStatusBadge } from '@repo/domain-ui/components/bgp-badges';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { ArrowDownToLine, ArrowUpFromLine, ShieldCheck } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { AddressChip, AsnChip, CircuitChip, DeviceChip, SummaryChip } from '~/components/summary-chips';

const parentRoute = getRouteApi('/_app/bgp/sessions/$sessionId');

const SessionIcon = entityIcon('bgpSession');

export const Route = createFileRoute('/_app/bgp/sessions/$sessionId/')({
  component: BgpSessionOverview,
});

function BgpSessionOverview() {
  const session = parentRoute.useLoaderData();

  return (
    <div className="space-y-4">
      <FactGrid>
        <FactCard icon={SessionIcon} title="Session" description="Peering identity and the device that runs it.">
          <SummaryRow label="Name">{session.name}</SummaryRow>
          <SummaryRow label="Status">
            <BgpSessionStatusBadge status={session.status} />
          </SummaryRow>
          <SummaryRow label="Device">
            <DeviceChip summary={session.device} />
          </SummaryRow>
          <SummaryRow label="Description">{session.description}</SummaryRow>
          <SummaryRow label="Organization">
            <SummaryChip kind="organization" summary={session.organization} />
          </SummaryRow>
        </FactCard>
        <FactCard
          icon={ShieldCheck}
          title="Policy"
          description="Shared template, the route filters on each direction and the circuit that carries it."
        >
          <SummaryRow label="Peer group">
            <SummaryChip kind="peerGroup" summary={session.peerGroup} />
          </SummaryRow>
          <SummaryRow label="Prefix list in">
            <SummaryChip kind="prefixList" summary={session.prefixListIn} />
          </SummaryRow>
          <SummaryRow label="Prefix list out">
            <SummaryChip kind="prefixList" summary={session.prefixListOut} />
          </SummaryRow>
          <SummaryRow label="Circuit">
            <CircuitChip summary={session.circuit} />
          </SummaryRow>
        </FactCard>
      </FactGrid>
      <FactGrid>
        <FactCard
          icon={ArrowUpFromLine}
          title="Local side"
          description="Our ASN and the address the session is sourced from."
        >
          <SummaryRow label="ASN">
            <AsnChip summary={session.localAsn} />
          </SummaryRow>
          <SummaryRow label="Address">
            <AddressChip summary={session.localAddress} />
          </SummaryRow>
        </FactCard>
        <FactCard icon={ArrowDownToLine} title="Remote side" description="The peer's ASN and address.">
          <SummaryRow label="ASN">
            <AsnChip summary={session.remoteAsn} />
          </SummaryRow>
          <SummaryRow label="Address">
            <AddressChip summary={session.remoteAddress} />
          </SummaryRow>
        </FactCard>
      </FactGrid>
    </div>
  );
}
