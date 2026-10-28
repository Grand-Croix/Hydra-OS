import { createFileRoute } from '@tanstack/react-router';
import { PrefixesCard } from '~/components/ipam/related-cards';

export const Route = createFileRoute('/_app/ipam/vrfs/$vrfId/prefixes')({
  staticData: { breadcrumb: 'Prefixes' },
  component: VrfPrefixes,
});

function VrfPrefixes() {
  const { vrfId } = Route.useParams();
  return (
    <PrefixesCard
      filter={{ vrfId }}
      description="Prefixes routed in this VRF."
      emptyMessage="No prefixes in this VRF"
    />
  );
}
