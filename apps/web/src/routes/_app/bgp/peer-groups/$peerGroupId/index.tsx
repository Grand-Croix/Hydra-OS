import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { entityIcon } from '~/components/entity-chip';
import { SummaryChip } from '~/components/summary-chips';

const parentRoute = getRouteApi('/_app/bgp/peer-groups/$peerGroupId');

const PeerGroupIcon = entityIcon('peerGroup');

export const Route = createFileRoute('/_app/bgp/peer-groups/$peerGroupId/')({
  component: BgpPeerGroupOverview,
});

function BgpPeerGroupOverview() {
  const group = parentRoute.useLoaderData();
  if (!group) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <PeerGroupIcon className="h-5 w-5" />
          Peer group
        </CardTitle>
        <CardDescription>Policy template shared by the sessions in the group.</CardDescription>
      </CardHeader>
      <CardContent>
        <SummaryRow label="Name">{group.name}</SummaryRow>
        <SummaryRow label="Description">{group.description}</SummaryRow>
        <SummaryRow label="Organization">
          <SummaryChip kind="organization" summary={group.organization} />
        </SummaryRow>
      </CardContent>
    </Card>
  );
}
