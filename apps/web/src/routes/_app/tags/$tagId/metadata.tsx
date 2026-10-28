import { TagMetadataFacts } from '@repo/domain-ui/components/tag-metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/tags/$tagId');

export const Route = createFileRoute('/_app/tags/$tagId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: () => <TagMetadataFacts tag={parentRoute.useLoaderData()} />,
});
