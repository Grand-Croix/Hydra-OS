import {
  Link as RouterLink,
  redirect as routerRedirect,
  useLocation,
  useMatches,
  useNavigate as useRouterNavigate,
  type AnyRouter,
} from '@tanstack/react-router';
import { createElement, useMemo, type ReactNode } from 'react';

import { pluginPath } from './plugin-path';
import {
  defineRoutes,
  type PluginHrefPath,
  type PluginLazyRoute,
  type PluginLinkProps,
  type PluginNavigateTarget,
  type PluginRedirectTarget,
  type PluginRouteDef,
  type PluginRouteHandle,
  type PluginRouteOptions,
} from './plugin-route';
import type { PluginRawSearch } from './slots';

// each router call names AnyRouter: the routes of a plugin are not in the route tree that the host registers, and
// this file is also compiled inside a host program, where the registered tree would type every call

function useActiveMatch(fullPath: string) {
  const match = useMatches<AnyRouter>().find((candidate) => candidate.fullPath === fullPath);
  if (!match) throw new Error(`plugin route "${fullPath}" is not active`);
  return match;
}

// with strictNullChecks off the router types `search` and `params` as `never`, so no value passes its check. This
// type names neither: both reach the router as unchecked properties, and `AnyRouter` checks them against no route
interface RouterTarget {
  to: string;
  replace?: boolean;
}

function routerTarget(target: { replace?: boolean }, to: string): RouterTarget {
  return { ...target, to };
}

/** The entry builders of one plugin. A page calls the hooks of the handle that `definePluginRoute` returns.
 * @experimental */
export function createPluginRoutes(pluginId: string) {
  const mount = pluginPath(pluginId, '');

  function definePluginRoute<const TPath extends `/${string}`>(path: TPath) {
    return <TSearch = PluginRawSearch, TLoaderData = undefined>(
      options: PluginRouteOptions<TPath, TSearch, TLoaderData>,
    ): PluginRouteHandle<TPath, TSearch, TLoaderData> => {
      const fullPath = `${mount}${path}`;
      return {
        kind: 'route',
        pluginId,
        path,
        options,
        useParams: () => useActiveMatch(fullPath).params,
        useLoaderData: () => useActiveMatch(fullPath).loaderData,
        useSearch: () => {
          const raw = useLocation<AnyRouter>().search;
          return useMemo(() => (options.validateSearch ? options.validateSearch(raw) : raw), [raw]);
        },
        useNavigate: () => {
          const navigate = useRouterNavigate<AnyRouter>();
          return (target) => navigate<AnyRouter, string>(routerTarget(target, '.'));
        },
      };
    };
  }

  function lazyPluginRoute<const TPath extends `/${string}`>(
    path: TPath,
    load: () => Promise<{ Route: PluginRouteDef<TPath> }>,
    eager: PluginLazyRoute<TPath>['eager'] = {},
  ): PluginLazyRoute<TPath> {
    return { kind: 'lazy', pluginId, path, eager, load };
  }

  return { definePluginRoute, lazyPluginRoute, defineRoutes };
}

/** Links between the routes of one plugin. `TPaths` is the union of its link targets, so a `to` that the table
 * does not declare is a type error. `pluginHref` takes an href of a target, such as `/users/1`. @experimental */
export function createPluginLinks<TPaths extends string>(pluginId: string) {
  const mount = pluginPath(pluginId, '');
  const absolute = (path: string) => (path === '/' ? mount : `${mount}${path}`);

  function Link(props: PluginLinkProps<TPaths>): ReactNode {
    return createElement(RouterLink<AnyRouter, string, string>, routerTarget(props, absolute(props.to)));
  }

  function useNavigate() {
    const navigate = useRouterNavigate<AnyRouter>();
    return (target: PluginNavigateTarget<TPaths>): Promise<void> =>
      navigate<AnyRouter, string>(routerTarget(target, target.to === undefined ? '.' : absolute(target.to)));
  }

  function redirect(target: PluginRedirectTarget<TPaths>): unknown {
    return 'href' in target
      ? routerRedirect<AnyRouter>(target)
      : routerRedirect<AnyRouter, string, string>(routerTarget(target, absolute(target.to)));
  }

  function pluginHref(path: PluginHrefPath<TPaths>): string {
    return absolute(path);
  }

  return { Link, useNavigate, redirect, pluginHref };
}
