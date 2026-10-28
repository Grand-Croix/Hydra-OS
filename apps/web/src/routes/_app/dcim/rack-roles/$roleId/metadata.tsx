import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/dcim/rack-roles/$roleId');

export const Route = createFileRoute('/_app/dcim/rack-roles/$roleId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: RackRoleMetadata,
});

function RackRoleMetadata() {
  const role = parentRoute.useLoaderData();
  return <MetadataFacts id={role.id} createdAt={role.createdAt} updatedAt={role.updatedAt} />;
}
