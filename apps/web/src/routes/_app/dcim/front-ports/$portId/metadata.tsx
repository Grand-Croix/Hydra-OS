import { createFileRoute } from '@tanstack/react-router';
import { PortDetailMetadata } from '~/components/ports/port-detail';

export const Route = createFileRoute('/_app/dcim/front-ports/$portId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: FrontPortMetadata,
});

function FrontPortMetadata() {
  const { portId } = Route.useParams();
  return <PortDetailMetadata kind="frontPort" portId={portId} />;
}
