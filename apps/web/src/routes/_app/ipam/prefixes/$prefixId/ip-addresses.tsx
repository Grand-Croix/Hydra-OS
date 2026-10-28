import { createFileRoute } from '@tanstack/react-router';
import { IpAddressesCard } from '~/components/ipam/related-cards';

export const Route = createFileRoute('/_app/ipam/prefixes/$prefixId/ip-addresses')({
  staticData: { breadcrumb: 'IP addresses' },
  component: PrefixIpAddresses,
});

function PrefixIpAddresses() {
  const { prefixId } = Route.useParams();
  return (
    <IpAddressesCard
      filter={{ prefixId }}
      description="Address records inside this network, in the same VRF."
      emptyMessage="No IP addresses in this prefix"
    />
  );
}
