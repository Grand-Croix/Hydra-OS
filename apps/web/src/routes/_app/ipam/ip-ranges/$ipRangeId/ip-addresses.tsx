import { createFileRoute } from '@tanstack/react-router';
import { IpAddressesCard } from '~/components/ipam/related-cards';

export const Route = createFileRoute('/_app/ipam/ip-ranges/$ipRangeId/ip-addresses')({
  staticData: { breadcrumb: 'IP addresses' },
  component: IpRangeAddresses,
});

function IpRangeAddresses() {
  const { ipRangeId } = Route.useParams();
  return (
    <IpAddressesCard
      filter={{ ipRangeId }}
      description="Address records between the range bounds, in the same VRF."
      emptyMessage="No IP addresses in this range"
    />
  );
}
