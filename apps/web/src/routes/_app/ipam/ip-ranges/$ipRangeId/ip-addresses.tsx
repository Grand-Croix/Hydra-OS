import { createFileRoute } from '@tanstack/react-router';
import { IpAddressTable } from '~/components/ip-addresses/ip-address-table';

export const Route = createFileRoute('/_app/ipam/ip-ranges/$ipRangeId/ip-addresses')({
  staticData: { breadcrumb: 'IP addresses' },
  component: IpRangeAddresses,
});

function IpRangeAddresses() {
  const { ipRangeId } = Route.useParams();
  return (
    <IpAddressTable
      name="ip-range-ip-addresses"
      filter={{ ipRangeId }}
      emptyMessage="No IP addresses in this range"
      description="Address records between the range bounds, in the same VRF."
    />
  );
}
