import { createFileRoute } from '@tanstack/react-router';
import { VlansTable } from '~/components/vlans/vlan-table';

export const Route = createFileRoute('/_app/ipam/vrfs/$vrfId/vlans')({
  staticData: { breadcrumb: 'VLANs' },
  component: VrfVlans,
});

function VrfVlans() {
  const { vrfId } = Route.useParams();
  return <VlansTable filter={{ vrfId }} hide="vrf" />;
}
