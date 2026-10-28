import { createFileRoute } from '@tanstack/react-router';
import { PortDetailOverview } from '~/components/ports/port-detail';

export const Route = createFileRoute('/_app/dcim/power-ports/$portId/')({
  component: PowerPortOverview,
});

function PowerPortOverview() {
  const { portId } = Route.useParams();
  return <PortDetailOverview kind="powerPort" portId={portId} />;
}
