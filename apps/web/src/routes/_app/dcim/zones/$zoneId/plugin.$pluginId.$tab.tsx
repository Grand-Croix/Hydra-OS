import { createFileRoute } from '@tanstack/react-router';

import { NotFound } from '~/components/not-found';
import { PluginDetailTabOutlet } from '~/plugin-host/plugin-detail-tab-outlet';

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/plugin/$pluginId/$tab')({
  component: ZonePluginTab,
  notFoundComponent: NotFound,
});

function ZonePluginTab() {
  const { zoneId, pluginId, tab } = Route.useParams();
  return <PluginDetailTabOutlet entity="zone" entityId={zoneId} pluginId={pluginId} segment={tab} />;
}
