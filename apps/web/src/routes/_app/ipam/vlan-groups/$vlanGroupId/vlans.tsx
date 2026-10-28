import { createFileRoute } from '@tanstack/react-router';
import { VlansTable } from '~/components/vlans/vlan-table';

export const Route = createFileRoute('/_app/ipam/vlan-groups/$vlanGroupId/vlans')({
  staticData: { breadcrumb: 'VLANs' },
  component: VlanGroupVlans,
});

function VlanGroupVlans() {
  const { vlanGroupId } = Route.useParams();
  return <VlansTable filter={{ vlanGroupId }} hide="vlanGroup" />;
}
