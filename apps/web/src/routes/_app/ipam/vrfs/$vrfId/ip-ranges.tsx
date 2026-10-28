import { createFileRoute } from '@tanstack/react-router';
import { IpRangesCard } from '~/components/ipam/related-cards';

export const Route = createFileRoute('/_app/ipam/vrfs/$vrfId/ip-ranges')({
  staticData: { breadcrumb: 'IP ranges' },
  component: VrfIpRanges,
});

function VrfIpRanges() {
  const { vrfId } = Route.useParams();
  return (
    <IpRangesCard
      filter={{ vrfId }}
      description="Address ranges carved out inside this VRF."
      emptyMessage="No IP ranges in this VRF"
    />
  );
}
