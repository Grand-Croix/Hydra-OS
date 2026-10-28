import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/ipam/asns/$asnId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: AsnMetadata,
});

function AsnMetadata() {
  const { asnId } = Route.useParams();
  const { data } = tsr.getAsn.useQuery({
    queryKey: ['asn', asnId],
    queryData: { params: { id: asnId } },
  });
  if (data?.status !== 200) return null;
  const asn = data.body;
  return (
    <MetadataFacts
      id={asn.id}
      createdAt={asn.createdAt}
      updatedAt={asn.updatedAt}
      related={[{ label: 'Organization', id: asn.organizationId }]}
    />
  );
}
