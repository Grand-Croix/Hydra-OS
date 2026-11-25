import type { GatedRouteAudience } from './route-policy';
import type { PluginFrontendModule } from './slots';

export interface PluginFrontendManifest {
  id: string;
  version: string;
  /** UI-only gate: apps/web skips the plugin for non-operators. The backend must still gate via `PluginOperatorGuard` / `ctx.requireOperator()`.
   * @deprecated use `audience: 'operator'` */
  operatorOnly?: boolean;
  /** Who gets this UI: apps/web checks it before it calls `frontend`. Default `'tenant'`, which is each viewer. UI-only: the backend must still gate each route.
   * @experimental */
  audience?: GatedRouteAudience;
  frontend: () => Promise<{ default: PluginFrontendModule } | PluginFrontendModule>;
}
