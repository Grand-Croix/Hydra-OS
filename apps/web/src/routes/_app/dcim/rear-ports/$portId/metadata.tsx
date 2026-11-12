import { createFileRoute } from '@tanstack/react-router';
import { PortDetailMetadata } from '~/components/ports/port-detail';

export const Route = createFileRoute('/_app/dcim/rear-ports/$portId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: RearPortMetadata,
});

function RearPortMetadata() {
  const { portId } = Route.useParams();
  return <PortDetailMetadata kind="rearPort" portId={portId} />;
}
