# Authoring Brokkr Plugins

This guide is for developers who want to extend a self-hosted Brokkr installation by publishing an npm package. To add a plugin package to this repository's tree, jump to [Adding a plugin package to this repo](#adding-a-plugin-package-to-this-repo).

> **Status:** The plugin system is at v0.6. Stable across seven layers: data (per-plugin Postgres schemas + boot-time migrations, or fully stateless), backend (lazy-loaded NestJS module), HTTP contracts (ts-rest + OpenAPI), configuration (Zod-validated typed settings), frontend (per-slot-typed contributions, plugin root routes with sub-paths, typed ts-rest client), the typed plugin **event bus** (`PLUGIN_EVENT_BUS` — fire-and-forget event coordination between core and plugins, backed by `BrokkrEventMap` extensible type registry), and the per-request **identity context** (`PLUGIN_REQUEST_CONTEXT` — typed access to `userId`, `email`, `organizationId`, `role`, `authType`, plus `requirePermission(resource, action)` / `requireSessionAuth()` guards). The `pnpm plugins:uninstall` CLI is implemented; broader plugin-auth surface (declarative `requiresRole` route metadata, `@Public()` SDK re-export) remains on the roadmap.

## What is a plugin

A Brokkr plugin is a single npm package that contributes any combination of:

- A **Postgres schema** owned by the plugin (tables, indexes, functions)
- One or more **SQL migrations** applied at host boot
- A **NestJS module** that adds controllers, services, queue consumers, etc.
- A **ts-rest contract** declaring HTTP endpoints
- A **Zod `configSchema`** so the host validates and injects typed settings
- **React components** that contribute to named slots in the host UI
- A **typed ts-rest client** (`initClient(contractFragment, ...)`) that wraps the plugin's own contract for end-to-end type-safe calls from the plugin's UI

A plugin runs in the same process as the host, with full access to NestJS DI and Postgres. **Treat installing a plugin as equivalent to running someone else's code with your database credentials.** See [Trust](#trust) below.

## Architecture in one paragraph

Each plugin ships **two manifests** — a backend manifest (`plugin.ts`, the package's default export) and a frontend manifest (`plugin-frontend.ts`, exposed via the `./frontend-manifest` subpath). They never reference each other. apps/api imports only the backend manifest; apps/web imports only the frontend manifest. That isolation is what keeps apps/web's bundle free of NestJS and what makes the OSS install flow work. Both manifests take the same `contractFragment` and spread the same `pluginManifest` constant from `manifest.ts`, which holds `id`, `version` and `operatorOnly`. Beyond that, they are fully independent.

## Package contract

Plugin authors install **`@hydrahost/plugin-sdk`** and depend on `@nestjs/common`, `@ts-rest/core`, `@ts-rest/nest`, `zod`, and (if shipping UI) `react` as peers. They do **not** depend on `@hydrahost/plugin-runtime` — that package is host-internal.

### `package.json`

```json
{
  "name": "@your-scope/brokkr-plugin-foo",
  "version": "0.1.0",
  "main": "./dist/cjs/plugin.js",
  "types": "./plugin.ts",
  "exports": {
    ".": { "types": "./plugin.ts", "require": "./dist/cjs/plugin.js", "import": "./dist/cjs/plugin.js" },
    "./frontend-manifest": { "types": "./plugin-frontend.ts", "import": "./dist/esm/plugin-frontend.js" },
    "./backend": {
      "types": "./backend/index.ts",
      "require": "./dist/cjs/backend/index.js",
      "import": "./dist/cjs/backend/index.js"
    },
    "./contract": {
      "types": "./contract.ts",
      "require": "./dist/cjs/contract.js",
      "import": "./dist/esm/contract.js"
    },
    "./frontend": { "types": "./frontend/index.ts", "import": "./dist/esm/frontend/index.js" },
    "./config": { "types": "./config.d.ts" },
    "./package.json": "./package.json"
  },
  "hydraos": {
    "id": "foo",
    "backend": ".",
    "frontend": { "kind": "bundled", "entry": "./frontend-manifest" },
    "enable": "when-configured"
  },
  "files": [
    "dist",
    "database",
    "plugin.ts",
    "plugin-frontend.ts",
    "contract.ts",
    "schemas.ts",
    "config.d.ts",
    "backend",
    "frontend"
  ],
  "scripts": { "build": "tsc --build" },
  "dependencies": {
    "zod": "^3.25.0"
  },
  "peerDependencies": {
    "@hydrahost/plugin-sdk": "^1.0.0",
    "@nestjs/common": ">=11",
    "@ts-rest/core": ">=3.51",
    "@ts-rest/nest": ">=3.51",
    "react": ">=19"
  }
}
```

The `hydraos` key is how the host finds your plugin. The host reads it from `package.json` with `readHydraosPackageMeta` from `@hydrahost/plugin-sdk`, which runs no plugin code. A key that does not parse fails boot. The `./package.json` export lets the host read the key directly. Without it, the host resolves the package entry and walks up to the nearest `package.json`.

| Field             | Required             | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`              | yes                  | The plugin id: lowercase words joined by `-`, at most 56 characters, so `plugin_<id>` fits the 63-byte Postgres identifier limit. It must equal the manifest `id` and be unique among the installed packages. It also names `HYDRAOS_PLUGIN_<ID>_*`                                                                                                                                                                                                                                               |
| `backend`         | for a hub plugin     | The subpath whose default export is the backend manifest. `"."` is the package root                                                                                                                                                                                                                                                                                                                                                                                                               |
| `frontend`        | for a plugin with UI | `{ "kind": "bundled", "entry": "<subpath>" }`. The web build imports the frontend manifest from `entry`. An optional `slots` object holds `defines`, the ids `<plugin-id>/<name>` of the slots that this plugin defines, and `replaces`, the ids of the core slots that it replaces, which core must mark replaceable. Each `defines` id must start with this plugin's id followed by `/`, and another key in `slots` fails boot. See "Define a slot for other plugins" and "Replace a core slot" |
| `enable`          | no                   | The default state: `true` (the default), `false`, or `"when-configured"`, which enables the plugin when its settings schema parses                                                                                                                                                                                                                                                                                                                                                                |
| `rank`            | no                   | The sidebar position of the frontend. Lower ranks come first, and a plugin without a rank comes after the ranked ones                                                                                                                                                                                                                                                                                                                                                                             |
| `bridge`, `agent` | no                   | The subpaths of a Bridge plugin manifest and a device agent plugin. The Bridge and agent registries do not read them yet                                                                                                                                                                                                                                                                                                                                                                          |
| `brand`           | for a brand plugin   | `{ "name", "entry", "icons"? }`: the product name, the subpath of the `defineBrand` module, and an optional icon folder. See "Writing a brand plugin"                                                                                                                                                                                                                                                                                                                                             |

The schema is `hydraosPackageMetaSchema` in `packages/plugin-sdk/src/package-meta.ts`. A built-in example is `@hydrahost/plugin-webvm-terminal`: `{ "id": "webvm-terminal", "backend": ".", "frontend": { "kind": "bundled", "entry": "./frontend-manifest" }, "enable": true, "rank": 30 }`.

The host looks only at the dependencies of `@hydrahost/plugins-config` and at the packages that the operator file (`hydraos.config.*`) lists. A dependency needs no operator-file entry unless you want to set `enabled` or `settings` there. A package that the operator file lists must be installed and must have a `hydraos` key, or boot fails.

Plugins must compile to `dist/`. The host API loads the backend half as CommonJS from `dist/cjs` through `exports.require`. The web build loads the frontend half as ESM from `dist/esm` through `exports.import`. Source `.ts` loading via Node's `--experimental-strip-types` does **not** work for workspace plugins.

Ship the `database/migrations/` directory in the published tarball (it's loaded at runtime, not compiled).

### Filesystem layout

```
your-plugin/
├── package.json
├── tsconfig.json                         # references tsconfig.backend.json and tsconfig.frontend.json
├── tsconfig.backend.json                 # CommonJS into dist/cjs: plugin.ts, contract.ts, schemas.ts, backend/
├── tsconfig.frontend.json                # ESM into dist/esm: plugin-frontend.ts, contract.ts, schemas.ts, frontend/
├── manifest.ts                           # id, version and operatorOnly, spread by both manifests
├── plugin.ts                             # backend manifest, default export
├── plugin-frontend.ts                    # frontend manifest, ./frontend-manifest subpath
├── contract.ts                           # ts-rest fragment (shared by both manifests)
├── schemas.ts                            # Zod schemas (configSchema, response shapes, types)
├── config.d.ts                           # PluginSettings augmentation, ./config subpath (type-only)
├── backend/                              # NestJS module
│   ├── index.ts                          # exports the module class + default
│   ├── foo.module.ts
│   ├── foo.controller.ts
│   └── foo.service.ts
├── frontend/                             # React components
│   ├── index.ts                          # exports PluginFrontendModule (slot contributions)
│   └── foo-widget.tsx
├── database/
│   └── migrations/
│       ├── 0001_create_things.sql
│       └── 0002_add_index.sql
└── dist/                                 # built (dist/cjs and dist/esm); published to npm
```

## The two manifests

### Shared manifest — `manifest.ts`

```typescript
import { defineManifest } from '@hydrahost/plugin-sdk';

export const pluginManifest = defineManifest({
  id: 'foo', // stable lowercase identifier, equal to the hydraos id
  version: '0.1.0', // equal to the package.json version
});
```

Both manifests spread `pluginManifest`, so their `id`, `version` and `operatorOnly` cannot drift. Add `operatorOnly: true` here to hide the UI from users who are not instance operators. List `manifest.ts` in `files`, and in each composite tsconfig `include` that lists `plugin.ts` or `plugin-frontend.ts`.

### Backend manifest — `plugin.ts`

```typescript
import { join } from 'path';
import { definePlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';
import { pluginManifest } from './manifest';
import { FooConfigSchema } from './schemas';

export const fooManifest = definePlugin({
  ...pluginManifest,
  schemaName: 'plugin_foo', // Postgres schema: plugin_ plus the id, with each - as _
  migrationsDir: join(__dirname, '..', '..', 'database', 'migrations'), // from dist/cjs back to the package root
  backendModule: () => import('./backend'), // lazy thunk — see below
  contract: contractFragment,
  configSchema: FooConfigSchema,
});

export default fooManifest;
```

**`backendModule` must be a lazy thunk.** A static reference (`backendModule: FooModule`) would pull the entire NestJS chain into apps/web's bundle via the manifest's import graph. The `() => import('./backend')` form keeps the backend module dynamically imported on the api side and entirely absent from the frontend bundle.

**Named export AND default export.** The host loads the default export of the subpath that `hydraos.backend` names, so the backend manifest must be that default export. The generated frontend barrel imports the frontend manifest by name instead: `<name>FrontendManifest`, where `<name>` is the package name in camelCase without its scope and without a leading `plugin-`. For `@your-scope/brokkr-plugin-foo` that name is `brokkrPluginFooFrontendManifest`, and for `@your-scope/plugin-foo` it is `fooFrontendManifest`. Export each manifest by name, then `export default`.

**`schemaName` must follow the id.** When present, it is `plugin_` plus the plugin id with each `-` changed to `_`: `foo` gives `plugin_foo`, and `hello-world` gives `plugin_hello_world`. Any other name fails boot, and the message names the plugin, the actual name, and the expected name.

**`schemaName` + `migrationsDir` are optional.** Plugins that don't own Brokkr-side state — typically thin integration adapters where a third-party service is the source of truth (e.g. `@hydrahost/plugin-helpdesk-pylon`) — omit both fields. The host's migrator skips the plugin entirely; no Postgres schema is created. Add them later if you ever need to store local state.

### Frontend manifest — `plugin-frontend.ts`

```typescript
import { defineFrontendPlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';
import { pluginManifest } from './manifest';

// the name the generated barrel imports for @your-scope/brokkr-plugin-foo
export const brokkrPluginFooFrontendManifest = defineFrontendPlugin({
  ...pluginManifest, // the same id, version and operatorOnly as the backend manifest
  frontend: () => import('./frontend'), // lazy thunk
  contract: contractFragment, // SAME reference the backend manifest uses
});

export default brokkrPluginFooFrontendManifest;
```

The frontend manifest references **only** ts-rest contracts (pure types + Zod) and React component thunks. Never NestJS, never Prisma, never anything Node-only. This file is what apps/web walks; keeping it small keeps the frontend bundle clean.

Use the **same `contractFragment` reference** in both manifests. Backend handler binding and frontend type-safe client calls then can't disagree — they're literally the same object.

## SQL migrations

Plain numbered SQL files. Filename pattern: `^(\d+)_([a-zA-Z0-9_-]+)\.sql$` — for example `0001_create_things.sql`. Use zero-padded prefixes so lexicographic sort matches numeric order.

```sql
-- 0001_create_things.sql
CREATE TABLE plugin_foo.things (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id   UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  payload     JSONB NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX things_device_id_idx ON plugin_foo.things(device_id);
```

Rules:

- Always qualify your tables with the schema name. The host creates the schema before running your migrations.
- Cross-schema foreign keys into `public.*` are fine. Plugins can FK into core tables; core never FKs into plugin tables.
- **Never edit a migration after it has been applied.** The runner verifies a sha256 checksum on every boot. A mismatch is a fatal error. To change schema, add a new `NNNN_*.sql`.
- Each `.sql` file runs in its own transaction.
- Multi-statement files are fine (separate with `;`).

**Migrations are forward-only.** There is no host-mediated rollback: the runner only ever applies forward migrations. `.down.sql` files are not a supported convention — ship only `NNNN_name.sql` files (any other name, including `.down.sql`, is rejected as an invalid filename at boot). To reverse schema, add a new forward migration. To remove a plugin's data entirely, drop its schema manually (see "Disabling and uninstalling" below).

## ts-rest contract

Plugin endpoints are first-class ts-rest routes. Use the same patterns as core, compose with `API_PREFIX` so paths match what NestJS registers:

```typescript
// contract.ts
import { API_PREFIX } from '@hydrahost/plugin-sdk';
import { initContract } from '@ts-rest/core';
import { ThingsListResponseSchema } from './schemas';

const c = initContract();

export const contractFragment = c.router(
  {
    fooListThings: {
      method: 'GET',
      path: '/plugins/foo/things', // must start with /plugins/{id}/
      responses: { 200: ThingsListResponseSchema },
      summary: 'List foo things',
      description: '…',
      metadata: { visibility: 'public' as const }, // public/internal/admin
    },
  },
  { pathPrefix: API_PREFIX }, // applies /api/v1
);
```

Path rules:

- Every route path must start with `/plugins/{your-plugin-id}/` (after `API_PREFIX` is applied). The host validates this at boot and fails fast on violations.
- Route **keys** must be unique across all enabled plugins. Convention: prefix keys with your plugin id (`fooListThings`, not `listThings`) so two community plugins can't collide.

## Backend module

Plugins are normal NestJS modules. The backend's `index.ts` exports BOTH a named class and a default for the lazy thunk to find:

```typescript
// backend/index.ts
import { FooModule } from './foo.module';

export { FooModule };
export default FooModule;
```

Inject the host's database client via `PLUGIN_PRISMA_CLIENT` and bind handlers to your contract via `@TsRestHandler`:

```typescript
// backend/foo.controller.ts
import { Controller } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';

import { contractFragment } from '../contract';
import { FooService } from './foo.service';

@Controller()
export class FooController {
  constructor(private readonly service: FooService) {}

  @TsRestHandler(contractFragment.fooListThings)
  listThings() {
    return tsRestHandler(contractFragment.fooListThings, async () => ({
      status: 200,
      body: await this.service.listThings(),
    }));
  }
}
```

```typescript
// backend/foo.service.ts
import { Inject, Injectable } from '@nestjs/common';
import { getPluginConfigToken, PLUGIN_PRISMA_CLIENT, PluginDb } from '@hydrahost/plugin-sdk';

import { FooConfig, ThingsListResponseSchema } from '../schemas';

const FOO_CONFIG_TOKEN = getPluginConfigToken('foo');

@Injectable()
export class FooService {
  constructor(
    @Inject(PLUGIN_PRISMA_CLIENT) private readonly db: PluginDb,
    @Inject(FOO_CONFIG_TOKEN) private readonly config: FooConfig,
  ) {}

  async listThings() {
    const rows = await this.db.$queryRawUnsafe<unknown>('SELECT * FROM plugin_foo.things ORDER BY recorded_at DESC');
    return ThingsListResponseSchema.parse(rows);
  }
}
```

`PluginDb` is a structural interface exposing `$queryRawUnsafe` and `$executeRawUnsafe`. The host's Prisma client satisfies it. If you need richer Prisma typings, declare `@prisma/client` as a peer dependency and type your injected client as `PrismaClient` directly — the host's instance is structurally compatible.

**Always validate raw query results with Zod before returning them.**

`@nestjs/schedule` runs a plugin `@Cron` job in every hub process. A hub with several replicas runs the job once per replica. A job that must run once per schedule takes a lock from `PLUGIN_REDIS_CLIENT` first. `setIfAbsent(key, value, ttlSeconds)` resolves `true` on one replica only, and the other replicas return without work. Do not release the lock when the run ends. Let the key expire, so that a replica whose timer fires late cannot run the same tick again. Pick a `ttlSeconds` shorter than the schedule interval, so that the next tick can take the key. A replica that stops mid-run holds the job until the key expires.

```typescript
import { PLUGIN_REDIS_CLIENT, type PluginRedisClient } from '@hydrahost/plugin-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import { FooSweeper } from './foo-sweeper';

@Injectable()
export class FooSweepCron {
  constructor(
    @Inject(PLUGIN_REDIS_CLIENT) private readonly redis: PluginRedisClient,
    private readonly sweeper: FooSweeper,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'foo-sweep' })
  async sweep(): Promise<void> {
    if (!(await this.redis.setIfAbsent('cron-lock:foo-sweep', '1', 9 * 60))) return;
    await this.sweeper.run();
  }
}
```

## Configuration

Plugins that need runtime settings (API keys, webhook URLs, thresholds) declare a Zod schema on the manifest. The host parses settings at boot and injects the parsed value into the plugin's NestJS services.

```typescript
// schemas.ts
import { envDefault } from '@hydrahost/plugin-sdk';
import { z } from 'zod';

export const FooConfigSchema = z.object({
  webhookUrl: z.string().min(1).default(envDefault('FOO_WEBHOOK_URL')).describe('Where to send alerts.'),
  threshold: z.number().int().positive().default(80),
});

export type FooConfig = z.infer<typeof FooConfigSchema>;
```

Self-hosters supply settings in the `settings` of your entry in the operator file (`hydraos.config.*`) or in the `HYDRAOS_PLUGIN_<ID>_SETTINGS` variable. A setting that neither gives falls back to your schema's default, so the host's plugins-config source names no plugin and reads none of your variables. A file outside the hub's working directory is named by `HYDRAOS_CONFIG`; the targets under `fixtures/` set it when they mount a file.

Settings are type-checked before boot. In a TypeScript operator file, `defineConfig` checks each entry's `settings` against your schema's input type, so a wrong field name or a wrong type is a compile error there. A JSON operator file whose `$schema` names `packages/plugins-config/dist/hydraos.config.schema.json` gets the same check from the editor. That file is built from your `configSchema`. Boot parses the settings again in both cases.

`defineConfig` sees your types only through a type-only `./config` subpath. Add a `config.d.ts` that augments `PluginSettings` under your package name:

```typescript
// config.d.ts
import type { z } from 'zod';

import type { FooConfigSchema } from './schemas';

declare module '@hydrahost/plugin-sdk' {
  interface PluginSettings {
    '@your-scope/brokkr-plugin-foo': z.input<typeof FooConfigSchema>;
  }
}
```

Export it as `"./config": { "types": "./config.d.ts" }` and list `config.d.ts` in `files`. The plugins-config generator imports the `./config` subpath of each installed plugin, so `defineConfig` picks up your types after the next `pnpm --filter @hydrahost/plugins-config build`. A plugin without `./config` still loads, but `defineConfig` accepts any settings for it.

### Rules

- **Secrets always come from environment variables.** Read them in the schema with `.min(1).default(envDefault('FOO_KEY'))`, so a missing variable fails the parse.
- **Use `.default(...)` liberally** so a plugin can be installed with `settings: {}` and still boot.
- **No computed values in the schema.** `configSchema` is for user-supplied settings, not for derived state.
- **Validation failures abort the host boot** with a formatted error listing each Zod issue.

## The typed event bus

Use the event bus when your plugin needs to react to things happening in core (org created, member added, device failed, zone alerting) — without core having to import your plugin. Events are **fire-and-forget**: emitters don't see handler results, handlers don't block emitters.

Subscribe in `onModuleInit` or `onApplicationBootstrap`, and unsubscribe on shutdown with the functions that `on()` returns. The hub applies plugin migrations before either hook runs. The bus injects via the `PLUGIN_EVENT_BUS` token and is typed against the extensible `BrokkrEventMap` interface.

```typescript
import { Inject, Injectable, type OnModuleInit, type OnModuleDestroy, Logger } from '@nestjs/common';
import { type BrokkrEventMap, PLUGIN_EVENT_BUS, type PluginEventBus } from '@hydrahost/plugin-sdk';

// Side-effect import: augments BrokkrEventMap locally — see below.
import './brokkr-events.types';

@Injectable()
export class FooEventSubscribers implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FooEventSubscribers.name);
  private readonly unsubscribers: Array<() => void> = [];

  constructor(@Inject(PLUGIN_EVENT_BUS) private readonly eventBus: PluginEventBus) {}

  onModuleInit(): void {
    this.unsubscribers.push(
      this.eventBus.on('organization.created', (e) => this.handleOrgCreated(e)),
      this.eventBus.on('device.failed', (e) => this.handleDeviceFailed(e)),
    );
  }

  onModuleDestroy(): void {
    for (const off of this.unsubscribers) off();
    this.unsubscribers.length = 0;
  }

  private async handleOrgCreated(event: BrokkrEventMap['organization.created']): Promise<void> {
    this.logger.log(`org "${event.id}" created — syncing external system`);
    // ... your side effect here
  }

  private async handleDeviceFailed(event: BrokkrEventMap['device.failed']): Promise<void> {
    // Throw freely — the host's bus wraps handlers in try/catch.
    // Async rejections are logged with the event name.
  }
}
```

### Declaring the events you consume

`BrokkrEventMap` lives in `@hydrahost/plugin-sdk` as an empty interface. Core declares the event types it emits via a TypeScript module augmentation in apps/api. **Plugins build in isolation** — apps/api's augmentation isn't visible at your plugin's `tsc` time — so plugins **mirror the event shapes they handle** in their own augmentation file:

```typescript
// backend/brokkr-events.types.ts
import type { OrganizationMembershipRole, TenantType } from '@hydrahost/plugin-sdk';

declare module '@hydrahost/plugin-sdk' {
  interface BrokkrEventMap {
    'organization.created': { id: string; name: string; tenantType: TenantType };
    'member.added': {
      organizationId: string;
      userId: string;
      email: string;
      firstName: string;
      lastName: string;
      role: OrganizationMembershipRole;
    };
    // ... only the events this plugin actually handles
  }
}

export {};
```

Then `import './brokkr-events.types';` in your subscriber file for the side effect.

**Type-drift risk.** Your mirror is a copy of apps/api's declaration. If core changes a payload shape, your mirror goes stale and you'll see TS errors at the next build, or runtime exceptions when the handler reads a renamed field. Pin your plugin's host-version compatibility in the README and revalidate after every Brokkr upgrade. A future SDK release will host the canonical `BrokkrEventMap` so this mirror can go away.

**Error isolation.** The host's `HostPluginEventBus` wraps every handler with try/catch and logs unhandled rejections — one handler's failure cannot affect siblings or fail the emitting service. You still don't get a return channel; handlers are observers, not interceptors.

**v1 in-process limitation.** Today the bus is in-process (`@nestjs/event-emitter`). If admin and main apps run as separate processes, events emitted in one don't reach the other. Plugins load in the main app, so admin-emitted events currently won't trigger your handler. A future switch to Redis pub/sub would close this without changing the SDK surface.

## Request context

Use `PLUGIN_REQUEST_CONTEXT` when your plugin needs the authenticated caller's identity — typically inside HTTP handlers. Populated by the host's `UnifiedIdentityGuard`; accessors throw `UnauthorizedException` outside a request lifecycle (cron jobs, queue workers).

```typescript
import { Controller, Inject } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { PLUGIN_REQUEST_CONTEXT, type PluginRequestContext } from '@hydrahost/plugin-sdk';

import { contractFragment } from '../contract';
import { FooService } from './foo.service';

@Controller()
export class FooController {
  constructor(
    private readonly service: FooService,
    @Inject(PLUGIN_REQUEST_CONTEXT) private readonly ctx: PluginRequestContext,
  ) {}

  @TsRestHandler(contractFragment.fooDoThing)
  doThing() {
    return tsRestHandler(contractFragment.fooDoThing, async () => {
      this.ctx.requirePermission('deployment', 'create'); // 403s unless the caller holds it
      // this.ctx.requireSessionAuth();                          // rejects API-key callers
      return { status: 200, body: await this.service.doThing(this.ctx.userId) };
    });
  }
}
```

Available fields: `userId`, `email`, `firstName`, `lastName`, `organizationId`, `role` (`OrganizationMembershipRole`), `authType` (`'session' | 'api-key'`).

`requirePermission(resource, action)` throws `ForbiddenException` unless the caller holds that `resource:action` permission. `requireSessionAuth()` rejects API-key callers — use it for operations that should never run from automation (MFA setup, password change, etc.). `requireInstanceOperator()` accepts only the designated instance-operator org.

**Operator plugin endpoints** use `PluginOperatorGuard` from `@hydrahost/plugin-sdk/nest`. It calls host-backed `ctx.requireOperator({ adminOrganizationId })`:

- Instance operators always pass.
- When `PLUGIN_OPERATOR_ADMIN_ORG` is provided with a non-empty string that matches the caller's `organizationId`, that org also passes. Empty string does not grant access.
- Omit the token for instance-operator only (this is `operator-hub`).
- Missing request identity fails closed.

```typescript
import { getPluginConfigToken } from '@hydrahost/plugin-sdk';
import { PLUGIN_OPERATOR_ADMIN_ORG, PluginOperatorGuard } from '@hydrahost/plugin-sdk/nest';

// PluginOperatorGuard must be a provider: an unresolvable controller-scoped guard is silently skipped (gate bypass), not a boot error.
@Module({
  controllers: [OperatorFooController],
  providers: [
    PluginOperatorGuard,
    {
      provide: PLUGIN_OPERATOR_ADMIN_ORG,
      useFactory: (config: FooConfig) => config.adminOrganizationId,
      inject: [getPluginConfigToken('foo')],
    },
  ],
})
export class FooModule {}
```

**Authentication is automatic.** `UnifiedIdentityGuard` is registered as an `APP_GUARD` in the host. Every plugin route runs through it before reaching your handler. The context is populated by the time your handler executes, or `UnauthorizedException` was already thrown — you never see unauthenticated calls.

**Public routes are the rare exception.** Import `PublicRoute` from `@hydrahost/plugin-sdk/nest` to opt out of host authentication. Reserve it for routes serving anonymous visitors that touch no tenant data, and never read `PLUGIN_REQUEST_CONTEXT` from them — its accessors throw without an identity.

Anonymous write endpoints must also use `PluginRateLimit` from `@hydrahost/plugin-sdk/nest`. Add `PluginRateLimitGuard` to the plugin module's providers, then declare a plugin-local policy:

```typescript
@PublicRoute()
@PluginRateLimit({ name: 'lead-submission', limit: 10, windowSeconds: 60 })
```

The host consumes the fixed window atomically in namespaced Redis, so limits hold across replicas and restarts. Requests without a resolved client IP fail closed with `429`.

**Don't reach for the host's `ContextService` directly.** Plugins distributed via npm have no path access to `apps/api/src/common/context/context.service`. The SDK token is the supported abstraction.

## Contracts

A contract is a role that one plugin implements and the host or another plugin reads. Core owns the ids under `hydraos/`, such as `hydraos/geocoder/v1`. A plugin defines its own contracts under its plugin id. An id has three segments, `<owner>/<name>/v<major>`, and a slot id has two, so the two never collide. Every contract export of the SDK is `@experimental` in 1.0.

### Declare a contract in `manifest.ts`

`manifest.ts` holds the contract fields, and both manifests spread it. A plugin that defines a contract also adds its implementation type to `PluginContractImplementations`, so `provides`, `provideContract` and every read type-check:

```ts
// manifest.ts
import { defineContract, defineManifest } from '@hydrahost/plugin-sdk';

export interface HelloWorldGreeter {
  greet(name: string): string;
}

declare module '@hydrahost/plugin-sdk' {
  interface PluginContractImplementations {
    'hello-world/greeter/v1': HelloWorldGreeter;
  }
}

export const pluginManifest = defineManifest({
  id: 'hello-world',
  version: '0.1.0',
  defines: [defineContract({ id: 'hello-world/greeter/v1', cardinality: 'one', runsOn: 'hub' })],
  provides: ['hello-world/greeter/v1'],
});
```

| Field      | Takes                                                           | Rule                                                                                                                              |
| ---------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `defines`  | contract definitions from `defineContract`                      | Ids under your own plugin id only. Core owns `hydraos/`.                                                                          |
| `provides` | contract ids, or `{ contract, key }` for a one-per-key contract | Your plugin becomes a candidate. The hub binds one candidate, or keeps every candidate of a `many` contract.                      |
| `requires` | contract ids                                                    | Boot fails when no provider is bound and no owner fallback runs. For a `many` contract, boot fails only when no candidate exists. |
| `optional` | contract ids                                                    | Your plugin reads them, and boot never fails on them.                                                                             |

The hub reads these fields from the backend manifest. A package whose `hydraos` key has no `backend` cannot define, provide or require a contract in SDK 1.0.

| Cardinality   | Binds                     | Definition fields                                                                                                                                                                                                                                                                                                              |
| ------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `one`         | one provider              | `fallback` names the core default that runs when no plugin holds the binding. `slots` groups web slots (see below). `presence: true` makes a contract with no implementation: only `provider()` reads it. `selection: 'explicit'` binds only through `bind`: boot fails while the contract has candidates and no `bind` entry. |
| `one-per-key` | one provider for each key | `keys` closes the key list. A key matches `^[A-Z][A-Z0-9_]*$`, such as `INFINIBAND`.                                                                                                                                                                                                                                           |
| `many`        | every candidate           | Each record stores its own choice, and `choose` reads it.                                                                                                                                                                                                                                                                      |

`runsOn: 'web'` marks a contract whose providers run only in the browser. It takes no hub implementation.

### Provide an implementation

List the class and `provideContract` in the backend module. The class keeps full dependency injection, and it reads its settings through `getPluginConfigToken(id)` as any provider does:

```ts
// backend/hello-world.module.ts
import { provideContract } from '@hydrahost/plugin-sdk';

@Module({
  controllers: [HelloWorldController],
  providers: [
    HelloWorldService,
    HelloWorldGreeterService,
    provideContract('hello-world/greeter/v1', HelloWorldGreeterService),
  ],
})
export class HelloWorldModule {}
```

`provideContract(id, Class, { key })` returns `{ provide: getContractToken(id, key), useExisting: Class }`. A keyed provider passes its key: `provideContract('hydraos/east-west-fabric/v1', UfmInfinibandProvider, { key: 'INFINIBAND' })`. The hub collects each implementation while it creates the Nest app, so a host service reads it before the hub listens. A plugin that lists a contract under `provides` without a matching `provideContract` fails boot:

```text
plugin hello-world provides "hello-world/greeter/v1", but its backend module has no provider for it. Add provideContract('hello-world/greeter/v1', <Class>) to its providers
```

A `provideContract` for an id that `provides` does not list stays inert.

### Read a contract

Inject `PLUGIN_CONTRACTS`. It reads only the ids that your manifest lists under `provides`, `requires` or `optional`:

```ts
import { PLUGIN_CONTRACTS, type PluginContracts } from '@hydrahost/plugin-sdk';

@Injectable()
export class WelcomeService {
  constructor(@Inject(PLUGIN_CONTRACTS) private readonly contracts: PluginContracts) {}

  welcome(name: string): string {
    return this.contracts.get('hello-world/greeter/v1')?.greet(name) ?? `hello, ${name}`;
  }
}
```

| Method               | Contract                       | Returns                                                                                                |
| -------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `provider(id, key?)` | `one`, `one-per-key`, presence | the plugin id that holds the binding, or `undefined`                                                   |
| `get(id, key?)`      | `one`, `one-per-key`           | the bound implementation, or `undefined` when the owner fallback runs or the contract has no candidate |
| `all(id)`            | `many`                         | every candidate with its implementation, in plugin-id order                                            |
| `choose(id, stored)` | `many`                         | `chosen`, `missing`, `required` or `off` for one stored choice                                         |

Read at call time, in a request handler or an event handler. A read in a constructor or a factory can run before the hub attaches the implementation, and then `get` throws `"<id>" is bound to <plugin>, and its implementation is not attached`. A read of an id that your manifest does not list throws, and so does a read method that does not fit the cardinality.

### Grouped slots

A `one` contract can list `slots`. While a candidate does not hold the binding, the web drops its contributions to those slots and keeps every other contribution. The hub logs the drop once at boot. `GET /api/v1/plugins/enabled` sends these rows as `bindings`, without the reason and the layer. A hub event handler that belongs to the grouped role checks `contracts.provider(id) === '<your plugin id>'` first.

### How the hub binds an implementation

```mermaid
flowchart LR
  M["manifest.ts: defines, provides, requires"] --> R["plugins-config resolver: one row per contract and key"]
  O["operator file: bind, prefer"] --> R
  R --> A["main.ts: assertContractBindings before migrations"]
  R --> C["collector in each plugin module"]
  P["backend module: provideContract"] --> C
  C --> H["HostContractRegistry"]
  H --> S["PLUGIN_CONTRACTS, scoped to one plugin"]
  H --> K["host services, at call time"]
  R --> W["GET /plugins/enabled: bindings"]
  W --> G["web registry: drop grouped slots of unbound candidates"]
```

Code: `packages/plugins-config/src/resolve-contracts.ts`, `apps/api/src/plugin-host/host-contract-registry.ts`, `apps/api/src/plugin-host/contract-collector.ts`, `apps/web/src/plugin-host/contract-groups.ts`

Operators pick providers with `bind` and `prefer` (see `apps/docs/content/extend/installing-plugins.mdx`, "Contract bindings").

## Frontend slots

Plugins extend the host UI at **named extension slots**. Each slot type has its own contribution shape, declared in the SDK's `SlotContributionMap` for a core slot and in `PluginSlotContributions` for a plugin slot. Some slots take a full React component (host renders it directly); others take plain data (host renders its own primitives using the data). The slot's shape is enforced at the type level — wrong-shape contributions are a compile error at the plugin's `slots` literal, never a runtime surprise.

The core slots live in `CORE_SLOTS` from `@hydrahost/plugin-sdk`. `CORE_SLOTS` and `CORE_SLOT_REPLACEABLE` are `@experimental`, but the slot ids follow the stable `ExtensionSlot` rule in "API versioning". Each core slot has a kind, and one plugin can replace a slot whose Replaceable cell is `yes` (see "Replace a core slot" below).

A kind names the shape of a contribution. The SDK exports one contribution type for each kind, and `P` is the props type of the contributed component. The kind names, `SlotKind` and these six types are `@experimental`:

- `nav.item`: `NavItemSlotContribution`, `{ label, to, rank?, external?, requiredPermission? }`. Data, not a component
- `page`: `PageSlotContribution<P>`, `{ label, component }`
- `block`: `BlockSlotContribution<P>`, `{ component, label? }`
- `action`: `ActionSlotContribution<P>`, `{ component }`
- `provider`: `ProviderSlotContribution<P>`, `{ component }`
- `banner`: `BannerSlotContribution<P>`, `{ component }`

A plugin slot uses these types (see "Define a slot for other plugins"). The defining plugin renders the fills, so for a plugin slot the kind is an agreement between the defining plugin and the plugins that fill it. A core slot has its own contribution type in `SlotContributionMap`, which the Shape column shows, and the Host renders column says what the host does with each contribution. The host renders every contribution to a core `provider` slot, as it does for the other kinds.

The core slots:

| Slot                           | Kind       | Replaceable | Shape                                                                                         | Host renders                                                  | Use for                                                         |
| ------------------------------ | ---------- | ----------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------- |
| `dashboard-widget`             | `block`    | yes         | `{ component, label? }`                                                                       | the plugin's component in a dashboard card titled `label`     | dashboard cards, custom widgets, freeform plugin UI             |
| `sidebar-nav`                  | `nav.item` | no          | `{ label, to, icon?, section?, sectionIcon?, external?, popup?, requiredPermission?, tabs? }` | the host's typed `<Link>` (or `<a>` if `external`/`popup`)    | nav entries that link to plugin routes or off-platform URLs     |
| `public-navbar`                | `nav.item` | no          | `{ label, to, external? }`                                                                    | the host's link in the public navbar                          | links on the public pages                                       |
| `inventory-page-extras`        | `block`    | no          | `{ component }`                                                                               | the plugin's component after the listing grid                 | lead-capture walls, banners, trackers on inventory pages        |
| `inventory-item-cta`           | `action`   | no          | `{ component }`                                                                               | the plugin's component in each listing-card footer            | secondary calls-to-action pre-filled with the card's specs      |
| `inventory-device-provision`   | `provider` | no          | `{ component }`                                                                               | primary CTA on `/_app/inventory/$deviceId`                    | a contract-pricing wall for unknown organizations               |
| `app-banner`                   | `banner`   | no          | `{ component }`                                                                               | the plugin's component above the page content                 | account-wide notices (billing onboarding, expiring credentials) |
| `deployment-header-actions`    | `action`   | no          | `{ component }`                                                                               | the plugin's component in the deployment header action row    | inline deployment actions (open a support ticket, run a tool)   |
| `deployment-overview-cards`    | `block`    | no          | `{ component }`                                                                               | the plugin's component at the bottom of the overview page     | per-deployment cards (support tickets, extra status panels)     |
| `organization-settings-extras` | `block`    | no          | `{ component }`                                                                               | the plugin's component at the bottom of the org settings page | per-organization settings cards (support channel, extra config) |

```tsx
// frontend/index.ts
import { defineFrontendModule } from '@hydrahost/plugin-sdk';

import { FooWidget } from './foo-widget';
import { HelloWorldPage } from './hello-world-page';

export default defineFrontendModule({
  slots: {
    'dashboard-widget': [{ component: FooWidget, label: 'Foo' }],
    'sidebar-nav': [{ label: 'Foo', to: '/plugins/foo' }],
  },
  rootRoute: {
    component: HelloWorldPage,
    label: 'Foo',
    description: 'Foo plugin overview and about page',
  },
});
```

**`dashboard-widget`** — the host frames each widget in a dashboard card and shows `label`, when it is set, as the card title. Your component renders the card body inside a `PluginErrorBoundary`, so a broken plugin does not crash the host. It receives `pluginId`.

**`sidebar-nav`** — you contribute **data, not a component**. The host renders its own typed `<Link>` using your `label`/`to`. This way plugins don't need to import `@tanstack/react-router` (or any other context-bearing library) to drop a link in the nav, and SPA navigation works because the Link comes from the host's bundle. The host auto-highlights the entry when the current URL starts with your `to` path, so sub-routes keep the entry active. The optional `icon` is a tiny React component receiving `{ className }` from the host — typically an inline SVG or a one-character glyph to avoid icon-library peer deps. The sidebar rows are text only, so the host does not draw `icon` on your entry there: it shows `icon` next to your entry in the hub web app's page search (⌘K), and falls back to the puzzle icon when you omit it. To put an icon in the sidebar itself, set `sectionIcon` on an entry of a section that only plugins create.

Optional fields:

- `section?: string` — group this entry under a collapsible heading bearing this name (matches the visual style of the host's platform-nav sections). Multiple plugins targeting the same `section` are co-located under one heading. When `section` matches the title of a host section (Operations, Business, Physical Infrastructure, Networking, My Rentals or Support & Tools; case does not matter), the entry goes at the end of that host section. An entry without a `section` goes under the "Plugins" heading.
- `sectionIcon?` — the icon of a section heading that only plugins create, a component like `icon`. The first entry of such a section that sets one gives the heading its icon, and a heading that no entry gives an icon shows the host's puzzle icon. A host section keeps its own icon, so the host ignores `sectionIcon` there.
- `external?: boolean` — render as `<a target="_blank" rel="noopener noreferrer">` instead of an SPA `<Link>`. The host skips active-state highlighting (the URL never matches an in-app route). Use for off-platform destinations like external portals or vendor dashboards.
- `popup?: boolean` — the host opens `to` in a popup window and never re-navigates a window that is still open, so the document's state is preserved across clicks. Use for same-origin documents that need their own top-level browsing context — e.g. the webvm-terminal plugin's terminal page. Takes precedence over `external`.
- `requiredPermission?: { resource, action }` — the host hides the entry unless the signed-in member holds this permission. It also hides the entry while the permissions load.
- `tabs?: { label, to }[]` — the list pages that this entry groups. The sidebar shows only the entry, which opens `to`, and keeps the entry active on the page of each tab. The host does not draw the tabs: each of your pages renders them itself.

**Address search** is core, not a slot. A geocoder plugin provides the `hydraos/geocoder/v1` contract and implements `GeocoderProvider` in its backend module. The host asks the bound provider for suggestions and renders the search box itself. When the provider's terms require a credit, set `attribution` on the provider, and the host shows it under the suggestions.

**`inventory-page-extras`** — rendered once per inventory listing page (public and authenticated), after the listing grid. The host passes `{ category?, userEmail?, hasListings, isAuthenticated }` so contributions can adapt to the page: lead walls only for anonymous visitors, banners only when listings exist, trackers only on public pages.

**`inventory-item-cta`** — rendered inside each inventory listing card's footer, below the primary action. The host passes `{ category?, userEmail?, device }` where `device` carries the card's hardware summary (GPU/CPU/memory/storage) for pre-filling forms.

**`app-banner`** — rendered above the page content on every authenticated app route. The host passes `{ pathname, organizationId }` so a contribution can suppress itself on its own pages and key its queries per organization (the host's query cache survives organization switches). It mounts on every navigation, so back it with a cached query (long `staleTime`, no refetch on focus) and render `null` when there is nothing to show.

**`deployment-header-actions`** and **`deployment-overview-cards`** — both rendered on a single deployment's page and share the `DeploymentSlotProps` shape `{ deploymentId, organizationId, deviceName, status }` (`status` is the deployment status value, or `null`). Header contributions render inline buttons (`size="sm"`) alongside the host's Reprovision/Settings/Rescue actions; overview contributions render a `Card` (or `null`) at the bottom of the overview page, below all host cards. The host renders neither slot until an active organization is resolved, so `organizationId` is always set. Key per-deployment queries on both `organizationId` and `deploymentId`.

**`organization-settings-extras`** — rendered at the bottom of the customer organization settings page, after the host's Details card. The host passes `{ organizationId }` and renders nothing until an active organization is resolved, so `organizationId` is always set. Contributions render a `Card` (or `null`) and should key per-organization queries on `organizationId`.

### Define a slot for other plugins

In this section and in "Fill another plugin's slot" and "Replace a core slot", `defineSlot`, `BlockSlotContribution`, `PluginSlotContributions`, `useSlotContributions`, `SlotRegionProps` and the `regions` field of a frontend module are `@experimental`: a minor SDK release can change them (see "API versioning"). The `slots` field of the `hydraos` key and the slot id form `<plugin-id>/<name>` have final names.

A plugin can define its own slot, so that other plugins extend its pages. A plugin slot id has the form `<plugin-id>/<name>`. Declare it in two places: the `hydraos` key, which the host reads without running plugin code, and the SDK type map, which gives each filler a type check.

```jsonc
// package.json
"hydraos": {
  "id": "acme",
  "backend": ".",
  "frontend": { "kind": "bundled", "entry": "./frontend-manifest", "slots": { "defines": ["acme/user-tabs"] } }
}
```

```tsx
// frontend/slots.ts
import { defineSlot, type BlockSlotContribution } from '@hydrahost/plugin-sdk';

declare module '@hydrahost/plugin-sdk' {
  interface PluginSlotContributions {
    'acme/user-tabs': BlockSlotContribution<{ userId: string }>;
  }
}

export const userTabsSlot = defineSlot({ id: 'acme/user-tabs', kind: 'block', description: 'Tabs on the user page.' });
```

`defineSlot` records the id, kind and description of the slot in your code. The host does not read it: the host knows a plugin slot only from the `hydraos` key.

Render the fills with `useSlotContributions` from `@hydrahost/plugin-sdk/react`:

```tsx
import { useSlotContributions } from '@hydrahost/plugin-sdk/react';

export function UserTabs({ userId }: { userId: string }) {
  return useSlotContributions('acme/user-tabs').map(({ pluginId, contribution }) => (
    <contribution.component key={pluginId} userId={userId} />
  ));
}
```

The host accepts a contribution to `acme/user-tabs` only while `acme` is enabled. Otherwise it logs one line that names both plugins and drops the contribution. A slot that an operator-only plugin defines counts as enabled when that plugin is enabled. Every hub on SDK 1.0.0 or later reads the `slots` field of the `hydraos` key.

### Fill another plugin's slot

The filling plugin declares the same type augmentation and contributes under the same key. Two declarations of one key with different shapes do not compile together.

```tsx
// frontend/index.ts of the filling plugin
import { defineFrontendModule, type BlockSlotContribution } from '@hydrahost/plugin-sdk';

import { BillingTab } from './billing-tab';

declare module '@hydrahost/plugin-sdk' {
  interface PluginSlotContributions {
    'acme/user-tabs': BlockSlotContribution<{ userId: string }>;
  }
}

export default defineFrontendModule({
  slots: { 'acme/user-tabs': [{ component: BillingTab, label: 'Billing' }] },
});
```

### Replace a core slot

One plugin can replace a core slot whose Replaceable cell is `yes`. The replacing plugin renders the whole slot and receives the contributions of the other plugins. Core adds no content of its own.

```jsonc
"frontend": { "kind": "bundled", "entry": "./frontend-manifest", "slots": { "replaces": ["dashboard-widget"] } }
```

```tsx
import { defineFrontendModule, type SlotRegionProps } from '@hydrahost/plugin-sdk';

function DashboardRegion({ contributions }: SlotRegionProps<'dashboard-widget'>) {
  return (
    <section className="grid gap-4">
      {contributions.map(({ pluginId, contribution }) => (
        <contribution.component key={pluginId} pluginId={pluginId} />
      ))}
    </section>
  );
}

export default defineFrontendModule({ regions: { 'dashboard-widget': DashboardRegion } });
```

The hub refuses to boot when two enabled plugins replace one slot, and the error names the `HYDRAOS_PLUGIN_<ID>_ENABLED` variable of each. The web logs and drops a replacement of a slot that core does not mark, a declared replacement with no region, and a region with no declaration.

## Plugin routes

Plugins that need standalone pages contribute a `rootRoute`. The host renders it at `/plugins/<plugin-id>` (the bare URL) AND `/plugins/<plugin-id>/<anything>` (any sub-path). The plugin owns its entire URL namespace.

```tsx
// frontend/foo-page.tsx
import type { PluginRouteProps } from '@hydrahost/plugin-sdk';
import { notFound } from '@tanstack/react-router';

export function FooPage({ pluginId, splat }: PluginRouteProps) {
  // splat = '' at the bare URL
  // splat = 'about' at /plugins/foo/about
  // splat = 'detail/123' at /plugins/foo/detail/123

  if (splat === '') return <Overview />;
  if (splat === 'about') return <About />;
  throw notFound();
}
```

The plugin parses the `splat` itself. Switch on the first segment, run a routing library internally, or use it as a state key — host doesn't care. Adding new sub-views in a plugin is a plugin-side change only, no host modifications needed.

**Match exhaustively and `throw notFound()` on anything else**, including unexpected trailing segments. A catch-all `return <Overview />` turns a mistyped or stale deep link into the wrong view with no indication that the URL was wrong. The host catches the throw and renders its own 404 page inside the app shell, the same page an unknown plugin id gets.

Discovery and access:

- The host's **`/plugins` index** lists every plugin with a `rootRoute`, using the `label` and `description` you provide.
- If your plugin also contributes a `sidebar-nav` entry, users can navigate from anywhere in the host.
- Direct URL access works too — anyone can paste `/plugins/foo/about` into the address bar.

The plugin component is rendered inside a `PluginErrorBoundary` so plugin render errors don't crash the host. The boundary rethrows `notFound()` instead of boxing it, so routing out of the plugin still works.

### Declared routes

`routes`, `defineRoutes`, `PluginRouteDef`, the props of a declared route and `pluginPath` are `@experimental`: a minor SDK release can change them (see "API versioning").

A plugin can declare a route table beside `rootRoute`. The host matches the table in order under `/plugins/<plugin-id>/`, then falls back to `rootRoute`. For a declared route the host owns the pending state, the error state, search validation and the permission check.

```tsx
import { defineFrontendModule, defineRoutes, type PluginRouteDef } from '@hydrahost/plugin-sdk';

import { FooOverview, FooPage, FooUser } from './pages';

const userRoute: PluginRouteDef<{ tab: string }> = {
  path: 'users/$userId',
  component: FooUser,
  validateSearch: (search) => ({ tab: typeof search.tab === 'string' ? search.tab : 'profile' }),
  requiredPermission: { resource: 'user', action: 'read' },
};

export default defineFrontendModule({
  rootRoute: { component: FooPage, label: 'Foo' },
  routes: defineRoutes([{ path: '', component: FooOverview }, userRoute]),
});
```

- A `$name` segment matches one path segment, and the component receives its value in `params`.
- `validateSearch` is a plain function from the raw search object to the value that the component receives as `search`. A throw renders the plugin error state, and a change of the search parameters clears it.
- A member who does not hold `requiredPermission` sees an access-denied card.
- An unmatched splat renders `rootRoute`, so a module with `routes` also declares `rootRoute`. The host logs and ignores a table without one.
- Build the URL of your own page with `pluginPath('foo', 'users/$userId', { userId })`.
- Each `$name` value must be one non-empty path segment. `pluginPath` encodes the value, and it throws for an empty value or a value that holds `/`.

### Internal navigation

Plugins navigate with the host router. `@tanstack/react-router` is a shared singleton: the web build dedupes it through `REACT_SINGLETON_DEDUPE` (`packages/vite-config/src/dedupe.ts`) and `BROWSER_SHARED_PACKAGES` (`packages/plugins-config/src/shared.ts`). A plugin's `<Link>`, `useNavigate` and `useLocation` therefore read the host's `RouterProvider`. Declare the router as a peer dependency with `"@tanstack/react-router": "^1"`, and do not bundle a copy.

Build the URL of your own page with `pluginPath` from `@hydrahost/plugin-sdk`. `pluginPath('foo', 'detail/$id', { id })` returns `/plugins/foo/detail/<id>`. The SDK has no route references for the pages of another plugin.

For sidebar nav, contribute data, not a component. The host renders the link (see `sidebar-nav` above).

## How the host wires a plugin UI

### From a slot contribution to a mount

```mermaid
flowchart TD
  hub["GET /plugins/enabled<br/>pluginIds, frontendKinds, plugins[]"] --> gate{"frontend kind set, operator gate passed,<br/>bundled version equals the hub version?"}
  barrel["generated frontend barrel<br/>frontendManifests, frontendSlotKeys"] --> gate
  gate -- "no" --> skip["frontend not loaded<br/>a version skew logs one warning"]
  gate -- "yes" --> load["load the frontend module<br/>slots, regions, rootRoute, routes"]
  barrel -.->|"defines, replaces"| rule
  load --> rule{"core slot id, or a plugin-id/name id<br/>that an enabled plugin defines?"}
  rule -- "no" --> drop["console.warn, contribution dropped"]
  rule -- "yes" --> slots["PluginRegistry.slots"]
  load --> regions{"key replaces the slot, core marks it replaceable,<br/>module exports a region, no earlier replacer?"}
  regions -- "no" --> dropRegion["console.warn, replacement dropped"]
  regions -- "yes" --> regionMap["PluginRegistry.regions"]
  slots --> mount["PluginSlot name=..."]
  regionMap --> mount
  mount --> which{"region registered for the slot?<br/>public-navbar renders host links before this check"}
  which -- "yes" --> regionRenderer["RegionRenderer<br/>the replacing plugin renders the slot"]
  which -- "no" --> componentRenderer["ComponentSlotRenderer<br/>one error boundary per contribution"]
  slots --> hook["useSlotContributions(slot)<br/>in the plugin that defines the slot"]
```

Code: `apps/web/src/plugin-host/registry.ts` (`loadPluginRegistry`, `slotDropReason`, `registerRegions`), `apps/web/src/plugin-host/plugin-slot.tsx` (`PluginSlot`), `apps/web/src/plugin-host/plugin-registry-provider.tsx` (`slotContributionsReader`), `packages/plugins-config/src/generate.ts` (`frontendSlotKeys`), `packages/plugin-sdk/src/package-meta.ts` (`hydraosFrontendSlotsSchema`)

### From a URL to a plugin page

```mermaid
flowchart TD
  url["/plugins/:pluginId/*splat"] --> pub{"public route redirect<br/>for this app mount?"}
  pub -- "yes" --> redirect["window.location.replace"]
  pub -- "no" --> entry{"route entry for pluginId?"}
  entry -- "no" --> nf["notFound()"]
  entry -- "yes" --> match{"matchPluginRoute(table, splat)<br/>first declared path with the same segments"}
  match -- "no match" --> root["rootRoute.component<br/>pluginId, splat"]
  match -- "match" --> perm{"requiredPermission held?"}
  perm -- "no" --> denied["AccessDeniedCard"]
  perm -- "yes" --> search["validateSearch(raw search), or the raw search without one<br/>a throw shows the plugin error state"]
  search --> declared["route.component<br/>pluginId, params, search"]
```

Code: `apps/web/src/plugin-host/plugin-route-dispatcher.tsx` (`PluginRouteDispatcher`, `DeclaredRoute`), `apps/web/src/plugin-host/match-plugin-route.ts` (`matchPluginRoute`), `packages/plugin-sdk/src/slots.ts` (`PluginRouteDef`, `defineRoutes`)

The web loads a bundled plugin UI only when its version equals the version that the hub lists for it. During a rolling deploy, a page that loaded before the deploy skips a plugin UI with another version and logs one warning; a reload loads it.

## Plugin's typed ts-rest client

Build a typed ts-rest client from your own contract and use it with plain React state. This is deliberately the simplest pattern — no React Query coupling, no provider context required beyond what every React app has.

```tsx
// frontend/foo-widget.tsx
import { useEffect, useState } from 'react';
import { initClient } from '@ts-rest/core';

import { contractFragment } from '../contract';

const client = initClient(contractFragment, { baseUrl: '', baseHeaders: {} });

type Thing = { id?: string; name?: string };

export function FooWidget({ pluginId }: { pluginId: string }) {
  const [things, setThings] = useState<Thing[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    client
      .fooListThings()
      .then((res) => {
        if (cancelled) return;
        if (res.status === 200) setThings(res.body);
        else setError(`HTTP ${res.status}`);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // …render things, error, loading state…
}
```

The returned `data` from `client.<route>()` is a discriminated union `{ status: 200; body: ... } | { status: 4xx | 5xx; body: ... }` derived from your contract's `responses` map. Status-narrow with `if (res.status === 200)` and the body type is precise — same type safety React Query's `useQuery` would give, with none of the context coupling.

### Why not `initTsrReactQuery` / React Query?

The first version of this guide recommended `initTsrReactQuery(contractFragment, ...).fooListThings.useQuery({...})`. It looked elegant but is fragile across hosts:

- `tsr.useQuery` reads from a **tsr-instance-specific** React context that's provided by `tsr.ReactQueryProvider`. The host can't wrap every plugin contribution in every plugin's own provider, so this context is typically missing in plugin components.
- React Query's `useQueryClient` also has to find a `QueryClientProvider` in scope. That works in principle, but only if the host's `@tanstack/react-query` module instance is the **same** instance the plugin's chunk bundled. Plugin chunks loaded via dynamic import often get their own copy unless the host's Vite config has `manualChunks` configured to share React Query — which plugin authors can't control.

Plain `initClient + useEffect` works regardless of host module-bundling, doesn't require host-side `dedupe`/`manualChunks` configuration, and adds no peer-dep surface for plugin authors. Plugins that genuinely need React Query caching can opt in **if** they're willing to require that the host configures shared chunks for it — but that's an advanced opt-in, not the default.

## Adding a plugin package to this repo

A plugin package in this repository's tree, for example under `packages/plugins/`, becomes a dependency of the **shared plugins-config workspace package**. The host then finds it through its `hydraos` key, and no host source file changes. The command edits the tracked `package.json` of `@hydrahost/plugins-config` and the lockfile, so it is a change to this repository and not the install route for a community plugin. The operator file sets `enabled` or `settings` when the defaults are not enough. See `apps/docs/content/extend/installing-plugins.mdx` for how the hub finds the file, presets, and environment overrides.

```bash
# 1. Add the workspace package as a dependency of plugins-config
pnpm --filter @hydrahost/plugins-config add @your-scope/brokkr-plugin-foo@workspace:*

# 2. Optional: list it in the operator file at the repo root, hydraos.config.ts or hydraos.config.json,
#    to set enabled or settings. webhookUrl needs no entry: its schema default reads FOO_WEBHOOK_URL.

# hydraos.config.ts imports the plugins-config source by relative path, so it needs no build and no dependency:
#   import { defineConfig } from './packages/plugins-config/src/config.ts';
#   export default defineConfig({
#     plugins: [{ package: '@your-scope/brokkr-plugin-foo', settings: { threshold: 90 } }],
#   });

# hydraos.config.json:
#   { "plugins": [{ "package": "@your-scope/brokkr-plugin-foo", "settings": { "threshold": 90 } }] }

# 3. Rebuild + restart
pnpm --filter @hydrahost/plugins-config build
pnpm --filter api build
pnpm dev:main
```

A community plugin does not use this route. It installs into the operator root, outside the tracked files of this repository. See "Community plugins in the operator root" in `apps/docs/content/extend/installing-plugins.mdx`.

Disabling without removing data: set `enabled: false` on the plugin's entry in the operator file. The plugin's Postgres schema and rows are preserved; re-enabling resumes migrations from the last applied row.

Uninstalling: run `pnpm plugins:uninstall <id>` with the hub's environment and operator file. After a confirmation, it drops the plugin's Postgres schema and clears its rows from `_brokkr_plugin_migrations`. Then it prints the manual follow-up steps, which include removing the plugin's entry from the operator file if it has one and removing the package: `pnpm --filter @hydrahost/plugins-config remove <package>` for a plugin in this repository, or `pnpm --dir <operator root> remove <package>` for a community plugin. Pass `--dry-run` to see the SQL first, or `--keep-data` to keep the schema and its rows.

The script refuses four cases before it runs any SQL:

- A final schema name that does not match `^plugin_[a-z0-9_]+$`, also when `--schema-name` gives it.
- A plugin for which the registry gives no schema name, unless you pass `--schema-name=<name>`. The script never guesses the name.
- A plugin that the registry reports as enabled, unless you pass `--force`. Do the steps in this order: disable the plugin or `pnpm remove` its package, deploy, then run the purge again. After a `pnpm remove`, pass `--schema-name=<name>`.
- Any purge when the script cannot read the registry, unless you pass `--force`. Without the registry, it cannot check whether the plugin is enabled.

## Writing a brand plugin

A brand plugin sets the product name, wordmark, mark and ASCII art of the web app. It has no backend, no frontend manifest and no migrations. With no brand plugin enabled, the web app shows Hydra OS. Two enabled brand plugins fail the build.

The web app reads the brand when it is **built**, so the first paint already shows it. Enabling, disabling or changing a brand needs a rebuild of the web app.

```json
{
  "name": "@your-scope/brand-acme",
  "version": "0.1.0",
  "type": "module",
  "exports": {
    "./brand": { "types": "./brand.tsx", "import": "./dist/brand.js" },
    "./package.json": "./package.json"
  },
  "hydraos": {
    "id": "brand-acme",
    "enable": false,
    "brand": { "name": "Acme Cloud", "entry": "./brand", "icons": "./icons" }
  },
  "files": ["dist", "brand.tsx", "icons"],
  "peerDependencies": {
    "@hydrahost/plugin-sdk": "^1.0.0",
    "react": ">=19"
  }
}
```

```tsx
// brand.tsx
import { defineBrand } from '@hydrahost/plugin-sdk';

export default defineBrand({
  Logo: (props) => (
    <svg viewBox="0 0 600 120" fill="currentColor" {...props}>
      {/* wordmark paths */}
    </svg>
  ),
  LogoMark: (props) => (
    <svg viewBox="0 0 120 120" fill="currentColor" {...props}>
      {/* mark paths */}
    </svg>
  ),
  ascii: ['ACME CLOUD'],
});
```

- `Logo` is the full wordmark and `LogoMark` the square mark. Both color themselves with `currentColor` and pass `className` through, because the host sizes and colors them.
- `ascii` lists one or more ASCII variants for the retro style. The web app picks one at random.
- `icons` is optional. The folder holds `favicon.ico`, `favicon-32x32.png`, `apple-touch-icon.png`, `icon-192x192.png` and `icon-512x512.png`. Without it, the web app keeps the core Hydra icons.
- A hub whose SDK predates the `brand` field rejects the key, so ship a brand plugin only where the hub runs an SDK release that includes it (the SDK changelog names it).

Install and enable it like any other plugin (see `apps/docs/content/extend/installing-plugins.mdx`). Keep `"enable": false` in the package, so the brand shows only where an operator turns it on.

## Trust

There is no sandbox. A plugin's code:

- Can query any data in your database (including other plugins' schemas and `public`)
- Can read any environment variable, including secrets
- Can make outbound network requests
- Runs with the same privileges as the host process

This is the same trust model as a Rails engine, a WordPress plugin, or a Vite plugin. Mitigations:

- Audit plugin source before installing
- Pin specific versions in `package.json` — never use `^` for untrusted plugins
- For sensitive deployments, maintain a private fork of any third-party plugin
- Prefer plugins you can read end-to-end in an evening over ones you can't

If you publish a plugin, document what data it reads, what it writes, and what network destinations it contacts.

## API versioning

`@hydrahost/plugin-sdk` follows semver from `1.0.0`. The fields and patterns documented above are stable within a major version:

- Adding optional manifest fields is non-breaking and ships in a minor release
- Removing or repurposing fields is breaking and ships only in a major release
- From SDK 1.0, a minor release marks a surface deprecated, and only a later major release removes it. This covers the SDK surface only, not operator-facing names such as environment variables
- Exports tagged `@experimental` are the exception: a minor release can change or remove them, and the SDK changelog lists each such change under Experimental. The SDK README lists these exports
- UI slots are never removed or renamed in a minor release. A minor release can add slots, so the `ExtensionSlot` union can gain members
- The SDK's root entry point names types from `@nestjs/common` and `react`. A plugin that type-checks with `skipLibCheck: false` needs `@nestjs/common`, `react` and `@types/react` installed
- The runtime (`@hydrahost/plugin-runtime`) is host-internal; its API may change without notice

Declare the SDK as a peer dependency with a caret range (`"@hydrahost/plugin-sdk": "^1.0.0"`), not as a dependency, so the host's copy is the one your plugin uses.

## Worked example

The reference plugin is `@hydrahost/plugin-hello-world` at `packages/plugins/hello-world/` in this repo. Read it end-to-end (~200 lines of code across the two manifests, contract, schemas, backend, and frontend) to see the full pattern. It intentionally exercises every layer: schema + migration, contract + handler, configSchema + typed settings, slot contributions (dashboard widget + sidebar nav), root route with sub-path dispatch, and typed ts-rest client.

## Module-duplication caveat for plugin UI

A library that depends on React **context** (a query client, a state library) is fragile across the plugin/host boundary when the plugin's chunk and the host's main bundle resolve it to different module instances. Symptoms include "No QueryClient set", "warning is not a function", and similar context-not-found errors. The host router and the `useSlotContributions` hook of `@hydrahost/plugin-sdk/react` are the exceptions. The router is a shared singleton (see "Internal navigation"). The SDK is one too when the plugin declares it as a peer dependency: the web build dedupes it and prebundles `@hydrahost/plugin-sdk/react`, so the hook reads the host's slot context.

**Plugin authors: keep other context libraries out.** Use `useState + useEffect + initClient` for data fetching (no React Query). Do not import `@tanstack/react-query`, `react-redux`, Zustand, or any other context-bearing library other than `@tanstack/react-router` and `@hydrahost/plugin-sdk/react` in plugin code.

**SDK-typed slots that need context** (e.g. `sidebar-nav`) are designed as data contributions — the plugin contributes plain values, the host renders the actual component using its own context-bound primitives. Use those slot types instead of trying to render context-dependent components yourself.

**If you absolutely need a context library** in a plugin widget, document it: state which library, which version, and that the host's Vite config must include it in both `resolve.dedupe` and `optimizeDeps.include`. Expect host installers to push back; it's a real operational burden.

## Publishing checklist

Before `npm publish`:

- [ ] `package.json` has a `hydraos` key whose `id` equals the manifest `id`, and `exports` includes `"./package.json"`
- [ ] `package.json` `files` array includes `dist`, `database`, both manifest sources, contract/schemas, `config.d.ts`, and `backend`/`frontend` directories
- [ ] The backend manifest is the default export of the `hydraos.backend` subpath, and the frontend manifest is exported as `<name>FrontendManifest` (see "The two manifests")
- [ ] `peerDependencies` declared for `@nestjs/common`, `@ts-rest/core`, `@ts-rest/nest` (backend), `react` (if shipping UI), and `@tanstack/react-router` as `^1` (if your UI imports the router). Do NOT add `@tanstack/react-query` or `@ts-rest/react-query` unless your widget actually opts in to them (and you document the host-side dedupe requirement).
- [ ] `@hydrahost/plugin-sdk` listed under `peerDependencies` with a caret range (`^1.0.0`)
- [ ] `backendModule` is a lazy thunk (`() => import('./backend')`), not a static class reference
- [ ] All ts-rest route paths start with `/plugins/{id}/`
- [ ] All ts-rest route keys prefixed with the plugin id
- [ ] `sidebar-nav` entries' `to` paths point at routes that exist (typically `/plugins/{id}` or a sub-path)
- [ ] `rootRoute` component handles its `splat` prop (at minimum, render the empty-splat case) and `throw notFound()` for sub-paths it does not own
- [ ] `dist/` builds clean with `tsc` (no `dist/` committed to git, but it must be in the published tarball — `npm pack --dry-run` to inspect)
- [ ] At least one migration tested end-to-end against a real Postgres
- [ ] README documents what the plugin reads, writes, and contacts
