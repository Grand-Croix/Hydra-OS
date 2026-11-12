import { createFileRoute } from '@tanstack/react-router';
import { PortDetailMetadata } from '~/components/ports/port-detail';

export const Route = createFileRoute('/_app/dcim/console-server-ports/$portId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: ConsoleServerPortMetadata,
});

function ConsoleServerPortMetadata() {
  const { portId } = Route.useParams();
  return <PortDetailMetadata kind="consoleServer" portId={portId} />;
}
