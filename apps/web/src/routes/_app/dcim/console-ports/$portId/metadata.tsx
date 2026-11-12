import { createFileRoute } from '@tanstack/react-router';
import { PortDetailMetadata } from '~/components/ports/port-detail';

export const Route = createFileRoute('/_app/dcim/console-ports/$portId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: ConsolePortMetadata,
});

function ConsolePortMetadata() {
  const { portId } = Route.useParams();
  return <PortDetailMetadata kind="console" portId={portId} />;
}
