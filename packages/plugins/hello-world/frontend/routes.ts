import type { PluginLinkPath } from '@hydrahost/plugin-sdk';

import { Route as OverviewRoute } from './pages/overview';
import { TopicRoute, TopicsIndexRoute, TopicsRoute } from './pages/topics';
import { defineRoutes, lazyPluginRoute, type HelloWorldPath } from './router';

export const routes = defineRoutes([
  OverviewRoute,
  lazyPluginRoute('/about', () => import('./pages/about')),
  TopicsRoute,
  TopicsIndexRoute,
  TopicRoute,
]);

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
// HelloWorldPath must name the link targets of the table, or this line fails to compile
export const linkPathsMatchTable: Same<PluginLinkPath<typeof routes>, HelloWorldPath> = true;
