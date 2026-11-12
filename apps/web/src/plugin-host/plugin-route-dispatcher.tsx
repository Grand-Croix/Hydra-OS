import type { PluginRawSearch } from '@hydrahost/plugin-sdk';
import { useSession } from '@repo/auth/client';
import { isRecord } from '@repo/utils';
import { notFound, useLocation } from '@tanstack/react-router';
import { Suspense, useLayoutEffect } from 'react';

import { AccessDeniedCard } from '~/components/access-denied-card';
import { BootScreen } from '~/components/boot-screen';
import { useActiveOrganizationId } from '~/hooks/use-active-organization-id';
import { usePermissions } from '~/hooks/use-permissions';

import { contributionAllowed } from './contribution-permission';
import { matchPluginRoute, type PluginRouteMatch } from './match-plugin-route';
import { PluginErrorBoundary } from './plugin-error-boundary';
import { usePluginRegistry } from './plugin-registry-provider';
import { publicRedirectFromPluginAppMount } from './public-routes';

interface Props {
  pluginId: string;
  splat: string;
}

interface DeclaredRouteProps {
  pluginId: string;
  match: PluginRouteMatch;
  search: PluginRawSearch;
  userEmail?: string;
  organizationId?: string;
}

function DeclaredRoute({ pluginId, match, search, userEmail, organizationId }: DeclaredRouteProps) {
  const { can, isLoading } = usePermissions();
  const { route, params } = match;
  if (route.requiredPermission && isLoading) return <BootScreen />;
  if (!contributionAllowed(route.requiredPermission, can, isLoading)) {
    return <AccessDeniedCard message="You don't have permission to open this page." />;
  }
  const value = route.validateSearch ? route.validateSearch(search) : search;
  const Component = route.component;
  return (
    <Suspense fallback={<BootScreen />}>
      <Component
        pluginId={pluginId}
        params={params}
        search={value}
        userEmail={userEmail}
        organizationId={organizationId}
      />
    </Suspense>
  );
}

export function PluginRouteDispatcher({ pluginId, splat }: Props) {
  const registry = usePluginRegistry();
  const { data: session } = useSession();
  const organizationId = useActiveOrganizationId();
  const location = useLocation();
  const publicHref = publicRedirectFromPluginAppMount(location.pathname, location.searchStr, registry.publicRoutes);

  useLayoutEffect(() => {
    if (publicHref) window.location.replace(publicHref);
  }, [publicHref]);

  if (publicHref) {
    return null;
  }

  const entry = registry.routes.get(pluginId);

  if (!entry) {
    throw notFound();
  }

  const match = matchPluginRoute(entry.table, splat);
  if (match) {
    return (
      <PluginErrorBoundary key={`${pluginId}:${splat}`} pluginId={pluginId} resetKey={location.searchStr}>
        <DeclaredRoute
          pluginId={pluginId}
          match={match}
          search={isRecord(location.search) ? location.search : {}}
          userEmail={session?.user?.email}
          organizationId={organizationId}
        />
      </PluginErrorBoundary>
    );
  }

  const Component = entry.route.component;
  return (
    <PluginErrorBoundary key={`${pluginId}:${splat}`} pluginId={pluginId}>
      <Component
        pluginId={pluginId}
        splat={splat}
        LoadingScreen={BootScreen}
        userEmail={session?.user?.email}
        organizationId={organizationId}
      />
    </PluginErrorBoundary>
  );
}
