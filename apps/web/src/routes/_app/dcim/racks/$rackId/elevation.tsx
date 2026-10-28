import { createFileRoute } from '@tanstack/react-router';
import { RackElevationCard } from '~/components/racks/rack-elevation-card';

export const Route = createFileRoute('/_app/dcim/racks/$rackId/elevation')({
  staticData: { breadcrumb: 'Elevation' },
  component: RackElevation,
});

function RackElevation() {
  const { rackId } = Route.useParams();
  return <RackElevationCard rackId={rackId} />;
}
