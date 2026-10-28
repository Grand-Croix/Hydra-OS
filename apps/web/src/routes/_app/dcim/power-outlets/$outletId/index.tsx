import { createFileRoute } from '@tanstack/react-router';
import { PortDetailOverview } from '~/components/ports/port-detail';

export const Route = createFileRoute('/_app/dcim/power-outlets/$outletId/')({
  component: PowerOutletOverview,
});

function PowerOutletOverview() {
  const { outletId } = Route.useParams();
  return <PortDetailOverview kind="powerOutlet" portId={outletId} />;
}
