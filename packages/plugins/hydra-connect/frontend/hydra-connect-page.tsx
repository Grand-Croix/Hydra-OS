import type { PluginRouteProps } from '@hydrahost/plugin-sdk';

import { hydraConnectQueryKeys, tsr } from './client';
import { ConnectionLine } from './connection-line';

export function HydraConnectPage({ organizationId = '', LoadingScreen }: PluginRouteProps) {
  const statusQuery = tsr.hydraConnectGetStatus.useQuery({ queryKey: hydraConnectQueryKeys.status(organizationId) });

  if (statusQuery.isLoading) return LoadingScreen ? <LoadingScreen /> : null;
  const status = statusQuery.data?.status === 200 ? statusQuery.data.body : null;

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6" data-testid="hydra-connect-page">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Hydra Connect</h1>
        {status ? (
          <ConnectionLine status={status} />
        ) : (
          <p className="text-muted-foreground text-sm">
            Connection status is unavailable: it needs instance-operator access with the hydra-connect:read permission.
          </p>
        )}
      </header>
    </div>
  );
}
