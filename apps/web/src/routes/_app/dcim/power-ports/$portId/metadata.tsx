import { createFileRoute } from '@tanstack/react-router';
import { PortDetailMetadata } from '~/components/ports/port-detail';

export const Route = createFileRoute('/_app/dcim/power-ports/$portId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: PowerPortMetadata,
});

function PowerPortMetadata() {
  const { portId } = Route.useParams();
  return <PortDetailMetadata kind="powerPort" portId={portId} />;
}
