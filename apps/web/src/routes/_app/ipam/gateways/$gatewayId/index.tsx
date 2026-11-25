import { Card, CardContent } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { Skeleton } from '@repo/ui/components/skeleton';
import { createFileRoute } from '@tanstack/react-router';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { tsr } from '~/lib/api';

const GatewayIcon = entityIcon('gateway');

export const Route = createFileRoute('/_app/ipam/gateways/$gatewayId/')({
  component: GatewayOverview,
});

function GatewayOverview() {
  const { gatewayId } = Route.useParams();

  const { data, isPending } = tsr.getGateway.useQuery({
    queryKey: ['gateway', gatewayId],
    queryData: { params: { id: gatewayId } },
  });

  if (isPending) {
    return (
      <FactGrid>
        {[1, 2].map((i) => (
          <Card key={i}>
            <CardContent className="space-y-3 pt-6">
              {[1, 2, 3].map((j) => (
                <Skeleton key={j} className="h-4 w-full" />
              ))}
            </CardContent>
          </Card>
        ))}
      </FactGrid>
    );
  }

  if (!data || data.status !== 200) {
    return null;
  }

  const gateway = data.body;

  return (
    <FactGrid>
      <FactCard icon={GatewayIcon} title="Gateway">
        <SummaryRow label="Gateway IP">
          <EntityChip kind="ipAddress" id={gateway.gatewayIpId} label={gateway.gatewayIp.address} />
        </SummaryRow>
        <SummaryRow label="Prefix">
          <EntityChip kind="prefix" id={gateway.prefixId} label={gateway.prefix.prefix} />
        </SummaryRow>
        <SummaryRow label="VRF">
          {gateway.vrf ? <EntityChip kind="vrf" id={gateway.vrf.id} label={gateway.vrf.name} /> : 'Global'}
        </SummaryRow>
        <SummaryRow label="Routing Priority">{gateway.routingPriority}</SummaryRow>
      </FactCard>
    </FactGrid>
  );
}
