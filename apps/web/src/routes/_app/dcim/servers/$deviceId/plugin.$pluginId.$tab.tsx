import { createFileRoute } from '@tanstack/react-router';

import { NotFound } from '~/components/not-found';
import { PluginDetailTabOutlet } from '~/plugin-host/plugin-detail-tab-outlet';

export const Route = createFileRoute('/_app/dcim/servers/$deviceId/plugin/$pluginId/$tab')({
  component: ServerPluginTab,
  notFoundComponent: NotFound,
});

function ServerPluginTab() {
  const { deviceId, pluginId, tab } = Route.useParams();
  return <PluginDetailTabOutlet entity="device" entityId={deviceId} pluginId={pluginId} segment={tab} />;
}
