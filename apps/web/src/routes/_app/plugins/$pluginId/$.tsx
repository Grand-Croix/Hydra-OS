import { createFileRoute } from '@tanstack/react-router';

import { NotFound } from '~/components/not-found';
import { PluginRouteDispatcher } from '~/plugin-host';

export const Route = createFileRoute('/_app/plugins/$pluginId/$')({
  component: PluginSplatRoute,
  notFoundComponent: NotFound,
});

function PluginSplatRoute() {
  const { pluginId, _splat } = Route.useParams();
  return <PluginRouteDispatcher pluginId={pluginId} splat={_splat ?? ''} />;
}
