import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute } from '@tanstack/react-router';
import { useIpAddress } from '~/components/ip-addresses/use-ip-address';

export const Route = createFileRoute('/_app/ipam/ip-addresses/$ipAddressId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: IpAddressMetadata,
});

function IpAddressMetadata() {
  const { ipAddressId } = Route.useParams();
  const { item: ipAddress } = useIpAddress(ipAddressId);
  return ipAddress ? (
    <MetadataFacts id={ipAddress.id} createdAt={ipAddress.createdAt} updatedAt={ipAddress.updatedAt} />
  ) : null;
}
