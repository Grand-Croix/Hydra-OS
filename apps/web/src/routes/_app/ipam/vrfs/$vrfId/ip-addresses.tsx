import { createFileRoute } from '@tanstack/react-router';
import { IpAddressTable } from '~/components/ip-addresses/ip-address-table';

export const Route = createFileRoute('/_app/ipam/vrfs/$vrfId/ip-addresses')({
  staticData: { breadcrumb: 'IP addresses' },
  component: VrfIpAddresses,
});

function VrfIpAddresses() {
  const { vrfId } = Route.useParams();
  return (
    <IpAddressTable
      name="vrf-ip-addresses"
      filter={{ vrfId }}
      hide="vrf"
      emptyMessage="No IP addresses in this VRF"
      description="Addresses unique within this VRF; the same address may exist in another one."
    />
  );
}
