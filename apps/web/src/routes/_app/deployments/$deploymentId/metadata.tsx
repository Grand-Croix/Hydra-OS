import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/deployments/$deploymentId');

export const Route = createFileRoute('/_app/deployments/$deploymentId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: DeploymentMetadata,
});

function DeploymentMetadata() {
  const deployment = parentRoute.useLoaderData();
  return (
    <MetadataFacts
      id={deployment.id}
      createdAt={deployment.createdAt}
      updatedAt={deployment.updatedAt ?? deployment.createdAt}
    />
  );
}
