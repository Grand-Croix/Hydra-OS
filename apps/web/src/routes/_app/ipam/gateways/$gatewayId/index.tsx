import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { Skeleton } from '@repo/ui/components/skeleton';
import { Link, createFileRoute } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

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
      <div className="grid gap-6 md:grid-cols-2">
        {[1, 2].map((i) => (
          <Card key={i}>
            <CardContent className="space-y-3 pt-6">
              {[1, 2, 3].map((j) => (
                <Skeleton key={j} className="h-4 w-full" />
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  if (!data || data.status !== 200) {
    return null;
  }

  const gateway = data.body;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="divide-border divide-y">
              <SummaryRow label="Gateway IP">
                <Link
                  to="/ipam/ip-addresses/$ipAddressId"
                  params={{ ipAddressId: gateway.gatewayIpId }}
                  className="font-mono text-sm hover:underline"
                >
                  {gateway.gatewayIp.address}
                </Link>
              </SummaryRow>
              <SummaryRow label="Prefix">
                <Link
                  to="/ipam/prefixes/$prefixId"
                  params={{ prefixId: gateway.prefixId }}
                  className="font-mono text-sm hover:underline"
                >
                  {gateway.prefix.prefix}
                </Link>
              </SummaryRow>
              <SummaryRow label="VRF">
                {gateway.vrf ? (
                  <Link to="/ipam/vrfs/$vrfId" params={{ vrfId: gateway.vrf.id }} className="text-sm hover:underline">
                    {gateway.vrf.name}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">Global</span>
                )}
              </SummaryRow>
              <SummaryRow label="Routing Priority">{gateway.routingPriority}</SummaryRow>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
