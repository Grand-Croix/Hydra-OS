import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/ipam/ip-addresses/$ipAddressId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: IpAddressMetadata,
});

function IpAddressMetadata() {
  const { ipAddressId } = Route.useParams();
  const { data } = tsr.getIpAddress.useQuery({
    queryKey: ['ip-address', ipAddressId],
    queryData: { params: { id: ipAddressId } },
  });
  if (data?.status !== 200) return null;
  const ipAddress = data.body;
  return (
    <MetadataFacts
      id={ipAddress.id}
      createdAt={ipAddress.createdAt}
      updatedAt={ipAddress.updatedAt}
      related={[{ label: 'VRF', id: ipAddress.vrfId }]}
    />
  );
}
