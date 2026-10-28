import type { Vlan } from '@repo/api-client';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { loadVlan } from '~/components/vlans/use-vlan';
import { VlanDetailLayout } from '~/components/vlans/vlan-detail';

export const Route = createFileRoute('/_app/ipam/vlans/$vlanId')({
  staticData: {
    breadcrumb: (data) => {
      const vlan = data as Vlan | null;
      return vlan ? `${vlan.name} (${vlan.vid})` : 'VLAN';
    },
  },
  loader: ({ context: { queryClient }, params }) => loadVlan(queryClient, params.vlanId),
  component: VlanLayout,
});

function VlanLayout() {
  const { vlanId } = Route.useParams();
  return (
    <VlanDetailLayout vlanId={vlanId}>
      <Outlet />
    </VlanDetailLayout>
  );
}
