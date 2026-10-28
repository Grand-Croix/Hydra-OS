import { Badge } from '@repo/ui/components/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { Skeleton } from '@repo/ui/components/skeleton';
import { getIpamStatusBadgeVariant } from '@repo/utils';
import { createFileRoute } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/ipam/ip-addresses/$ipAddressId/')({
  component: IpAddressOverview,
});

function IpAddressOverview() {
  const { ipAddressId } = Route.useParams();

  const { data, isPending } = tsr.getIpAddress.useQuery({
    queryKey: ['ip-address', ipAddressId],
    queryData: { params: { id: ipAddressId } },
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

  const ipAddress = data.body;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="divide-border divide-y">
              <SummaryRow label="Address">
                <span className="font-mono">{ipAddress.address}</span>
              </SummaryRow>
              <SummaryRow label="Status">
                <Badge variant={getIpamStatusBadgeVariant(ipAddress.status)}>{ipAddress.status}</Badge>
              </SummaryRow>
              <SummaryRow label="DNS Name">{ipAddress.dnsName}</SummaryRow>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
