import type { Type } from '@nestjs/common';
import type { AppRouter } from '@ts-rest/core';
import type { z } from 'zod';

import type { ContractDeclarations } from './contracts';
import type { BrokkrGateName } from './gates';
import type { PluginCspContribution } from './plugin-csp';
import type { PluginDocument } from './plugin-document';
import type { PluginPermissionDefinition } from './plugin-permissions';

export interface PluginManifest<TConfigSchema extends z.ZodTypeAny | undefined = z.ZodTypeAny | undefined>
  extends ContractDeclarations {
  id: string;

  version: string;

  /** mirrors `PluginFrontendManifest.operatorOnly` so that `GET /plugins/enabled` can report it; it gates no backend route, so use `PluginOperatorGuard`.
   * @experimental */
  operatorOnly?: boolean;

  schemaName?: string;

  migrationsDir?: string;

  /** Lazy import, e.g. `() => import('./backend')` — a thunk so backend code never enters the apps/web bundle and gets its own chunk on the api side. */
  backendModule?: () => Promise<{ default: Type<unknown> } | Type<unknown>>;

  /** @experimental */
  contract?: AppRouter;

  configSchema?: TConfigSchema;

  allowedGates?: readonly BrokkrGateName[];

  /** Catalog keys this plugin owns. Merged for every loaded plugin, including disabled ones. */
  permissions?: readonly PluginPermissionDefinition[];

  bridgeModule?: () => Promise<{ default: Type<unknown> } | Type<unknown>>;

  /** CSP sources the host adds, while this plugin is enabled, to the app policy: the policy of every response that no plugin document claims. */
  csp?: PluginCspContribution;

  /** Pages with their own headers and CSP, while this plugin is enabled.
   * @experimental */
  documents?: readonly PluginDocument[];
}

/** the fields that both manifests of a plugin spread from one `manifest.ts`, so the two halves cannot disagree on them.
 * @experimental */
export interface PluginManifestBase extends ContractDeclarations {
  id: string;
  version: string;
  operatorOnly?: boolean;
}
