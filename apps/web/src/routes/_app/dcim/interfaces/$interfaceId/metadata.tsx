import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute } from '@tanstack/react-router';
import { useInterface } from '~/components/interfaces/use-interface';

export const Route = createFileRoute('/_app/dcim/interfaces/$interfaceId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: InterfaceMetadata,
});

function InterfaceMetadata() {
  const { interfaceId } = Route.useParams();
  const { item: iface } = useInterface(interfaceId);
  return iface ? <MetadataFacts id={iface.id} createdAt={iface.createdAt} updatedAt={iface.updatedAt} /> : null;
}
