import { createFileRoute } from '@tanstack/react-router';
import { PortDetailOverview } from '~/components/ports/port-detail';

export const Route = createFileRoute('/_app/dcim/console-server-ports/$portId/')({
  component: ConsoleServerPortOverview,
});

function ConsoleServerPortOverview() {
  const { portId } = Route.useParams();
  return <PortDetailOverview kind="consoleServer" portId={portId} />;
}
