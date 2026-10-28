import { createFileRoute } from '@tanstack/react-router';
import { PortDetailOverview } from '~/components/ports/port-detail';

export const Route = createFileRoute('/_app/dcim/rear-ports/$portId/')({
  component: RearPortOverview,
});

function RearPortOverview() {
  const { portId } = Route.useParams();
  return <PortDetailOverview kind="rearPort" portId={portId} />;
}
