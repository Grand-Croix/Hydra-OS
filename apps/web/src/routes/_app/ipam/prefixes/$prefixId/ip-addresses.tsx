import { createFileRoute } from '@tanstack/react-router';
import { IpAddressTable } from '~/components/ip-addresses/ip-address-table';

export const Route = createFileRoute('/_app/ipam/prefixes/$prefixId/ip-addresses')({
  staticData: { breadcrumb: 'IP addresses' },
  component: PrefixIpAddresses,
});

function PrefixIpAddresses() {
  const { prefixId } = Route.useParams();
  return (
    <IpAddressTable
      name="prefix-ip-addresses"
      filter={{ prefixId }}
      emptyMessage="No IP addresses in this prefix"
      description="Address records inside this network, in the same VRF."
    />
  );
}
