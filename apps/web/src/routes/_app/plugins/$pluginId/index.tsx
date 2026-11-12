import { createFileRoute } from '@tanstack/react-router';

import { NotFound } from '~/components/not-found';
import { PluginRouteDispatcher } from '~/plugin-host';

export const Route = createFileRoute('/_app/plugins/$pluginId/')({
  component: PluginRootRoute,
  // Caught here, the dispatcher's notFound() renders inside the _app shell; left to _app it replaces the shell.
  notFoundComponent: NotFound,
});

function PluginRootRoute() {
  const { pluginId } = Route.useParams();
  return <PluginRouteDispatcher pluginId={pluginId} splat="" />;
}
