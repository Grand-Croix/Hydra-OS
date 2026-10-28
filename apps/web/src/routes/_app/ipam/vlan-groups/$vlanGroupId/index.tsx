import { createFileRoute } from '@tanstack/react-router';
import { VlanGroupOverview } from '~/components/vlan-groups/vlan-group-detail';

export const Route = createFileRoute('/_app/ipam/vlan-groups/$vlanGroupId/')({
  component: VlanGroupOverviewRoute,
});

function VlanGroupOverviewRoute() {
  const { vlanGroupId } = Route.useParams();
  return <VlanGroupOverview vlanGroupId={vlanGroupId} />;
}
