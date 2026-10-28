import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/ipam/gateways/$gatewayId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: GatewayMetadata,
});

function GatewayMetadata() {
  const { gatewayId } = Route.useParams();
  const { data } = tsr.getGateway.useQuery({
    queryKey: ['gateway', gatewayId],
    queryData: { params: { id: gatewayId } },
  });
  if (data?.status !== 200) return null;
  const gateway = data.body;
  return (
    <MetadataFacts
      id={gateway.id}
      createdAt={gateway.createdAt}
      updatedAt={gateway.updatedAt}
      related={[
        { label: 'Gateway IP', id: gateway.gatewayIpId },
        { label: 'Prefix', id: gateway.prefixId },
        { label: 'VRF', id: gateway.vrfId },
      ]}
    />
  );
}
