import { createFileRoute } from '@tanstack/react-router';
import { CableDetailOverview } from '~/components/cables/cable-detail';

export const Route = createFileRoute('/_app/dcim/cables/$cableId/')({
  component: CableOverviewRoute,
});

function CableOverviewRoute() {
  const { cableId } = Route.useParams();
  return <CableDetailOverview cableId={cableId} />;
}
