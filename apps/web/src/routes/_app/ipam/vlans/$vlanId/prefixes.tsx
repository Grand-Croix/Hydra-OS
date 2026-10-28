import { createFileRoute } from '@tanstack/react-router';
import { VlanPrefixes } from '~/components/vlans/vlan-detail';

export const Route = createFileRoute('/_app/ipam/vlans/$vlanId/prefixes')({
  staticData: { breadcrumb: 'Prefixes' },
  component: VlanPrefixesRoute,
});

function VlanPrefixesRoute() {
  const { vlanId } = Route.useParams();
  return <VlanPrefixes vlanId={vlanId} />;
}
