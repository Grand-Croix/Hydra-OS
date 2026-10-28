import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/ipam/ip-ranges/$ipRangeId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: IpRangeMetadata,
});

function IpRangeMetadata() {
  const { ipRangeId } = Route.useParams();
  const { data } = tsr.getIpRange.useQuery({
    queryKey: ['ip-range', ipRangeId],
    queryData: { params: { id: ipRangeId } },
  });
  if (data?.status !== 200) return null;
  const ipRange = data.body;
  return (
    <MetadataFacts
      id={ipRange.id}
      createdAt={ipRange.createdAt}
      updatedAt={ipRange.updatedAt}
      related={[
        { label: 'Organization', id: ipRange.organizationId },
        { label: 'Prefix', id: ipRange.prefixId },
        { label: 'VRF', id: ipRange.vrfId },
        { label: 'Zone', id: ipRange.zoneId },
        { label: 'Role', id: ipRange.roleId },
      ]}
    />
  );
}
