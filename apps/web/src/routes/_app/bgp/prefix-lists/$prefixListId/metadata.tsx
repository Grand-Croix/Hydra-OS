import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/bgp/prefix-lists/$prefixListId');

export const Route = createFileRoute('/_app/bgp/prefix-lists/$prefixListId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: PrefixListMetadata,
});

function PrefixListMetadata() {
  const list = parentRoute.useLoaderData();
  return (
    <MetadataFacts
      id={list.id}
      createdAt={list.createdAt}
      updatedAt={list.updatedAt}
      related={[{ label: 'Organization', id: list.organizationId }]}
    />
  );
}
