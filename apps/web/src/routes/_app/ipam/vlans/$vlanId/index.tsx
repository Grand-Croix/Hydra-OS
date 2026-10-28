import { createFileRoute } from '@tanstack/react-router';
import { VlanOverview } from '~/components/vlans/vlan-detail';

export const Route = createFileRoute('/_app/ipam/vlans/$vlanId/')({
  component: VlanOverviewRoute,
});

function VlanOverviewRoute() {
  const { vlanId } = Route.useParams();
  return <VlanOverview vlanId={vlanId} />;
}
