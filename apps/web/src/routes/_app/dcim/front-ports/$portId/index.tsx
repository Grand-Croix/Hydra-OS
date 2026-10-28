import { createFileRoute } from '@tanstack/react-router';
import { PortDetailOverview } from '~/components/ports/port-detail';

export const Route = createFileRoute('/_app/dcim/front-ports/$portId/')({
  component: FrontPortOverview,
});

function FrontPortOverview() {
  const { portId } = Route.useParams();
  return <PortDetailOverview kind="frontPort" portId={portId} />;
}
