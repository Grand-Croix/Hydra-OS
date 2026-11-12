import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute } from '@tanstack/react-router';
import { useCable } from '~/components/cables/use-cable';

export const Route = createFileRoute('/_app/dcim/cables/$cableId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: CableMetadata,
});

function CableMetadata() {
  const { cableId } = Route.useParams();
  const { item: cable } = useCable(cableId);
  return cable ? <MetadataFacts id={cable.id} createdAt={cable.createdAt} updatedAt={cable.updatedAt} /> : null;
}
