import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute } from '@tanstack/react-router';
import { usePrefix } from '~/components/prefixes/use-prefix';

export const Route = createFileRoute('/_app/ipam/prefixes/$prefixId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: PrefixMetadata,
});

function PrefixMetadata() {
  const { prefixId } = Route.useParams();
  const { item: prefix } = usePrefix(prefixId);
  if (!prefix) return null;
  return (
    <MetadataFacts
      id={prefix.id}
      createdAt={prefix.createdAt}
      updatedAt={prefix.updatedAt}
      related={[
        { label: 'Organization', id: prefix.organizationId },
        { label: 'VRF', id: prefix.vrfId },
        { label: 'Zone', id: prefix.zoneId },
        { label: 'VLAN', id: prefix.vlanId },
        { label: 'IPAM role', id: prefix.prefixRoleId },
        { label: 'Associated prefix', id: prefix.associatedPrefixId },
      ]}
    />
  );
}
