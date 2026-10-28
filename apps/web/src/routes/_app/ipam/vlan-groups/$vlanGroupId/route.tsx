import type { VlanGroup } from '@repo/api-client';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { loadVlanGroup } from '~/components/vlan-groups/use-vlan-group';
import { VlanGroupDetailLayout } from '~/components/vlan-groups/vlan-group-detail';

export const Route = createFileRoute('/_app/ipam/vlan-groups/$vlanGroupId')({
  staticData: { breadcrumb: (data) => (data as VlanGroup | null)?.name ?? 'VLAN group' },
  loader: ({ context: { queryClient }, params }) => loadVlanGroup(queryClient, params.vlanGroupId),
  component: VlanGroupLayout,
});

function VlanGroupLayout() {
  const { vlanGroupId } = Route.useParams();
  return (
    <VlanGroupDetailLayout vlanGroupId={vlanGroupId}>
      <Outlet />
    </VlanGroupDetailLayout>
  );
}
