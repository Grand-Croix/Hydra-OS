import { createFileRoute } from '@tanstack/react-router';
import { VrfOverview } from '~/components/vrfs/vrf-detail';

export const Route = createFileRoute('/_app/ipam/vrfs/$vrfId/')({
  component: VrfOverviewRoute,
});

function VrfOverviewRoute() {
  const { vrfId } = Route.useParams();
  return <VrfOverview vrfId={vrfId} />;
}
