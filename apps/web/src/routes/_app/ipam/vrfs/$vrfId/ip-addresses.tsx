import { createFileRoute } from '@tanstack/react-router';
import { IpAddressesCard } from '~/components/ipam/related-cards';

export const Route = createFileRoute('/_app/ipam/vrfs/$vrfId/ip-addresses')({
  staticData: { breadcrumb: 'IP addresses' },
  component: VrfIpAddresses,
});

function VrfIpAddresses() {
  const { vrfId } = Route.useParams();
  return (
    <IpAddressesCard
      filter={{ vrfId }}
      description="Addresses unique within this VRF; the same address may exist in another one."
      emptyMessage="No IP addresses in this VRF"
    />
  );
}
