import { createFileRoute } from '@tanstack/react-router';
import { PortDetailMetadata } from '~/components/ports/port-detail';

export const Route = createFileRoute('/_app/dcim/power-outlets/$outletId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: PowerOutletMetadata,
});

function PowerOutletMetadata() {
  const { outletId } = Route.useParams();
  return <PortDetailMetadata kind="powerOutlet" portId={outletId} />;
}
