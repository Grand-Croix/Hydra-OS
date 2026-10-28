import { createFileRoute } from '@tanstack/react-router';
import { PortDetailOverview } from '~/components/ports/port-detail';

export const Route = createFileRoute('/_app/dcim/console-ports/$portId/')({
  component: ConsolePortOverview,
});

function ConsolePortOverview() {
  const { portId } = Route.useParams();
  return <PortDetailOverview kind="console" portId={portId} />;
}
