import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';

const parentRoute = getRouteApi('/_app/dcim/zctrls/$zctrlId');

export const Route = createFileRoute('/_app/dcim/zctrls/$zctrlId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: ZctrlMetadata,
});

function ZctrlMetadata() {
  const zctrl = parentRoute.useLoaderData();
  return (
    <MetadataFacts
      id={zctrl.id}
      related={[{ label: 'Zone', id: zctrl.zone?.id ?? null }]}
      createdAt={zctrl.created_at}
      updatedAt={zctrl.updated_at}
    />
  );
}
