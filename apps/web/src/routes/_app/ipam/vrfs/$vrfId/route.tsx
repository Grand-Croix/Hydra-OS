import type { Vrf } from '@repo/api-client';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { loadVrf } from '~/components/vrfs/use-vrf';
import { VrfDetailLayout } from '~/components/vrfs/vrf-detail';

export const Route = createFileRoute('/_app/ipam/vrfs/$vrfId')({
  staticData: { breadcrumb: (data) => (data as Vrf | null)?.name ?? 'VRF' },
  loader: ({ context: { queryClient }, params }) => loadVrf(queryClient, params.vrfId),
  component: VrfLayout,
});

function VrfLayout() {
  const { vrfId } = Route.useParams();
  return (
    <VrfDetailLayout vrfId={vrfId}>
      <Outlet />
    </VrfDetailLayout>
  );
}
